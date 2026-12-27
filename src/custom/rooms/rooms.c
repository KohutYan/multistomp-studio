/*
 * rooms.c -- Rooms: a Death By Audio Rooms-inspired multi-mode reverb, MS-70CDR.
 *
 * One reverb core (Freeverb-style: 6 damped comb filters in parallel -> 3 series
 * allpass diffusers) feeds six selectable "room" characters. TIME is the global
 * decay; FREQ and DEPTH are reinterpreted per mode; MIX blends dry/wet.
 *
 * 6 knobs:
 *   Mode  (params[5]) - 0 ROOM · 1 DIGIT · 2 PEAK · 3 GATE · 4 WAVE · 5 GONG
 *   Time  (params[6]) - reverb decay (all modes)
 *   Freq  (params[7]) - per-mode: damping / crush-rate / filter freq /
 *                       gate-time / LFO rate / gong pitch
 *   Depth (params[8]) - per-mode: size / bit-depth / resonance / threshold /
 *                       mod-depth / regen
 *   Mix   (params[9]) - dry/wet
 *   Thresh (params[10]) - GATE only: how loud the playing must be to open it
 *
 * SAFE-DSP (docs/SAFE-DSP-RULES.md):
 *   - NO `switch` and no dense int if/else: the mode is selected BRANCHLESSLY
 *     with float compares (en = (mode==k)?1:0), which are predicated selects,
 *     not a jump table. (A jump table's indirect branch is unrelocated here and
 *     freezes the DSP -- it was Mangle's freeze bug.)
 *   - Reverb reads are all at FIXED distances (ROOM's size picks others and
 *     fades to them); the only moving read (WAVE) is feed-FORWARD (never fed
 *     back). Both patterns are hardware-proven.
 *   - DIGIT and GATE measure the signal and work relative to it. A guitar
 *     reaches this effect at around -40 dBFS RMS, not near full scale: fixed
 *     steps and thresholds left silence there (2.01 and before).
 *   - No static/const arrays: the comb/allpass tunings live in the ctx[3] state
 *     (RAM), initialised from scalar literals.
 *   - No runtime divide (ring wrap is compare+reset, crush inverse is built in
 *     the IEEE exponent field), no modulo, no float->unsigned cast, no math lib
 *     (polynomial sine). Feedback is soft-clipped and denormals are flushed, so
 *     even self-oscillating modes stay bounded and never stall the FPU.
 *   ctx[11]/ctx[12] magic shuttle preserved; ctx[3] arena validated + cleared.
 */

#include <stdint.h>

#include "../../airwindows/common/zoom_params.h"
#include "rooms_params.h"

#ifndef ROOMS_AUDIO_FUNC
#define ROOMS_AUDIO_FUNC Fx_REV_Rooms
#endif

#define ROOMS_DO_PRAGMA(x) _Pragma(#x)
#define ROOMS_EXPAND_PRAGMA(x) ROOMS_DO_PRAGMA(x)
#define ROOMS_CODE_SECTION(f) ROOMS_EXPAND_PRAGMA(CODE_SECTION(f, ".audio"))

ROOMS_CODE_SECTION(ROOMS_AUDIO_FUNC)

#define ZDL_PTR(type, word) ((type)(uintptr_t)(word))

#define RM_MAGIC   0x524F4F4Du        /* 'ROOM' */
#define RM_VERSION 3u                 /* 3: RoomsState as of 2.02 */

/* Freeverb-derived comb + allpass tunings (44.1 kHz), and their cumulative
 * offsets into one contiguous float buffer. */
#define RM_C0 1116u
#define RM_C1 1188u
#define RM_C2 1277u
#define RM_C3 1356u
#define RM_C4 1422u
#define RM_C5 1491u
#define RM_A0 556u
#define RM_A1 441u
#define RM_A2 341u
#define RM_WAVE 2048u                 /* WAVE mod-delay ring */

#define RM_O0 0u
#define RM_O1 (RM_O0 + RM_C0)
#define RM_O2 (RM_O1 + RM_C1)
#define RM_O3 (RM_O2 + RM_C2)
#define RM_O4 (RM_O3 + RM_C3)
#define RM_O5 (RM_O4 + RM_C4)
#define RM_OA0 (RM_O5 + RM_C5)
#define RM_OA1 (RM_OA0 + RM_A0)
#define RM_OA2 (RM_OA1 + RM_A1)
#define RM_OWAVE (RM_OA2 + RM_A2)
#define RM_TOTAL (RM_OWAVE + RM_WAVE)

#define RM_CLEAR_STEP 4096u
#define RM_INGAIN     0.040f
#define RM_TWO_PI     6.2831853f
#define RM_WAVE_MASKF 2047.0f
#define RM_FADE       0.0009765625f   /* 1/1024 a sample: 23 ms from one mode or size to the next.
                                       * 128 callbacks exactly, so a fade ends on its end */
#define RM_SETTLE     440u            /* callbacks (80 ms) a mode must stay chosen: the ones a turn of the
                                       * knob only passes are not played */

typedef struct RoomsState {
    uint32_t magic;
    uint32_t version;
    uint32_t initialized;
    uint32_t clearIndex;

    uint32_t combOff[6], combLen[6], combPos[6];
    float    combLp[6];              /* damping low-pass state per comb */
    uint32_t allOff[3], allLen[3], allPos[3];

    uint32_t wavePos;                /* WAVE mod-delay write head */
    float    lfo;                    /* WAVE LFO phase */
    float    svfLp, svfBp;           /* PEAK/GONG state-variable filter */
    float    shReg;                  /* DIGIT sample-hold register */
    uint32_t shCnt;                  /* DIGIT sample-hold counter */
    uint32_t fpd;                    /* anti-denormal dither */

    uint32_t mode, modeNext, modeWait;   /* playing, seen on the knob, callbacks since it was seen */
    float    gain[6];                /* how much of each mode is heard; moves by RM_FADE */
    uint32_t tapA[6], tapB[6];       /* comb read offsets: playing, and being faded to */
    float    size, sizeNext, sizeFade;
    float    keyEnv, keyPeak;        /* GATE: the playing now, and at its loudest lately */
    float    gate;                   /* GATE: how far open */
    uint32_t gateHold;
    float    level;                  /* DIGIT: level of the reverb */
    float    preLp, postLp;          /* DIGIT: around the sample-hold */
} RoomsState;

static inline float rm_abs(float x) { return x < 0.0f ? -x : x; }

static inline float rm_sin(float x)
{
    const float twoPi = 6.28318530718f, pi = 3.14159265359f, inv = 0.15915494309f;
    x = x - twoPi * (float)((int)(x * inv));
    if (x < -pi) x += twoPi;
    if (x > pi) x -= twoPi;
    float y = 1.2732395447f * x - 0.4052847346f * x * rm_abs(x);
    return y + 0.225f * (y * rm_abs(y) - y);
}

/* unity-slope soft clip (safe in feedback loops) */
static inline float rm_soft(float x)
{
    if (x > 1.5f) return 1.0f;
    if (x < -1.5f) return -1.0f;
    return x - (x * x * x) * 0.14814815f;
}

/* 1/x for x > 0, without a divide */
static inline float rm_rcp(float x)
{
#ifdef __TI_COMPILER_VERSION__
    float r = _rcpsp(x);
    r = r * (2.0f - x * r);
    return r * (2.0f - x * r);
#else
    return 1.0f / x;
#endif
}

/* e^(8x) for |x| <= 0.6: the series, then three squarings */
static inline float rm_exp8(float x)
{
    float e = 1.0f + x * (1.0f + x * (0.5f + x * (0.16666667f + x * 0.041666667f)));
    e = e * e; e = e * e;
    return e * e;
}

void ROOMS_AUDIO_FUNC(unsigned int *ctx)
{
    float *params = ZDL_PTR(float *, ctx[1]);
    float *fxBuf  = ZDL_PTR(float *, ctx[5]);

    unsigned int *magicSrc = ZDL_PTR(unsigned int *, ctx[12]);
    unsigned int *magicDst = ZDL_PTR(unsigned int *, *(unsigned int *)ZDL_PTR(unsigned int *, ctx[11]));
    *magicDst = *magicSrc;

    if (params[0] < 0.5f) return;

    volatile unsigned int *desc = ZDL_PTR(volatile unsigned int *, ctx[3]);
    if (!desc) return;
    uintptr_t base = (uintptr_t)desc[0];
    uintptr_t end  = (uintptr_t)desc[1];
    if (base == 0u || end <= base) return;
    if ((base & 3u) != 0u) return;

    uintptr_t bufBase = (base + sizeof(RoomsState) + 7u) & ~(uintptr_t)7u;
    if (bufBase + (uintptr_t)RM_TOTAL * 4u > end) return;

    RoomsState *st = (RoomsState *)base;
    float *buf = (float *)bufBase;

    if (st->magic != RM_MAGIC || st->version != RM_VERSION) {
        st->magic = RM_MAGIC;
        st->version = RM_VERSION;
        st->initialized = 0u;
        st->clearIndex = 0u;
        st->combOff[0]=RM_O0; st->combOff[1]=RM_O1; st->combOff[2]=RM_O2;
        st->combOff[3]=RM_O3; st->combOff[4]=RM_O4; st->combOff[5]=RM_O5;
        st->combLen[0]=RM_C0; st->combLen[1]=RM_C1; st->combLen[2]=RM_C2;
        st->combLen[3]=RM_C3; st->combLen[4]=RM_C4; st->combLen[5]=RM_C5;
        st->allOff[0]=RM_OA0; st->allOff[1]=RM_OA1; st->allOff[2]=RM_OA2;
        st->allLen[0]=RM_A0;  st->allLen[1]=RM_A1;  st->allLen[2]=RM_A2;
        for (int i=0;i<6;i++){ st->combPos[i]=0u; st->combLp[i]=0.0f; }
        for (int i=0;i<3;i++) st->allPos[i]=0u;
        st->wavePos=0u; st->lfo=0.0f; st->svfLp=0.0f; st->svfBp=0.0f;
        st->shReg=0.0f; st->shCnt=0u; st->fpd=0x2468ACE1u;
        st->mode=6u; st->modeNext=6u; st->modeWait=0u;    /* 6: none yet */
        st->size=1.0f; st->sizeNext=1.0f; st->sizeFade=0.0f;
        for (int i=0;i<6;i++){ st->gain[i]=0.0f; st->tapA[i]=0u; st->tapB[i]=0u; }
        st->keyEnv=0.0f; st->keyPeak=0.0f; st->gate=0.0f; st->gateHold=0u;
        st->level=0.0f; st->preLp=0.0f; st->postLp=0.0f;
    }
    if (st->fpd == 0u) st->fpd = 0x2468ACE1u;

    if (!st->initialized) {
        uint32_t e = st->clearIndex + RM_CLEAR_STEP;
        if (e > RM_TOTAL) e = RM_TOTAL;
        for (uint32_t i = st->clearIndex; i < e; i++) buf[i] = 0.0f;
        st->clearIndex = e;
        if (e >= RM_TOTAL) st->initialized = 1u;
        return;
    }

    float modeN = zoom_param_norm01(params[ROOMS_MODE_SLOT],  ROOMS_MODE_DEFAULT_NORM);
    float timeN = zoom_param_norm01(params[ROOMS_TIME_SLOT],  ROOMS_TIME_DEFAULT_NORM);
    float freq  = zoom_param_norm01(params[ROOMS_FREQ_SLOT],  ROOMS_FREQ_DEFAULT_NORM);
    float depth = zoom_param_norm01(params[ROOMS_DEPTH_SLOT], ROOMS_DEPTH_DEFAULT_NORM);
    float mix   = zoom_param_norm01(params[ROOMS_MIX_SLOT],   ROOMS_MIX_DEFAULT_NORM);
    float thresh = zoom_param_norm01(params[ROOMS_THRESH_SLOT], ROOMS_THRESH_DEFAULT_NORM);

    /* MODE: the knob's six steps, stored as step / 100. Above them a value from before
     * 2.10, when the six were spread over 0-100. */
    int mode = (int)(modeN * 100.0f + 0.5f);
    if (mode > 5) mode = (int)(modeN * 5.999f);
    if (mode < 0) mode = 0; else if (mode > 5) mode = 5;
    /* The knob passes other modes on its way: one is taken once it stays */
    if ((uint32_t)mode != st->modeNext) { st->modeNext = (uint32_t)mode; st->modeWait = 0u; }
    else if (st->modeWait < RM_SETTLE) st->modeWait++;
    int first = (st->mode > 5u);                       /* just loaded: start in it, without a fade */
    if (first || st->modeWait >= RM_SETTLE) st->mode = st->modeNext;
    mode = (int)st->mode;

    /* branchless mode enables (predicated compares, never a jump table) */
    float step[6];
    for (int k = 0; k < 6; k++) {
        float to = (mode == k) ? 1.0f : 0.0f;
        if (first) st->gain[k] = to;
        step[k] = (to > st->gain[k]) ? RM_FADE : (to < st->gain[k]) ? -RM_FADE : 0.0f;
    }
    float enRoom = st->gain[0], enGong = st->gain[5];  /* what the settings below glide with */

    float wetMix = mix, dry = 1.0f - mix;

    /* --- global decay; GONG's depth pushes it toward self-oscillation --- */
    /* Time -> decay, geometric rather than linear in fb.
     *
     * fb used to be a straight lerp 0.70..0.983. Because T60 goes as
     * 1/ln(fb), that put 0.65s..2.5s across the FIRST THREE QUARTERS of the
     * knob and 2.5s..13.6s in the last quarter -- so most of the travel did
     * almost nothing and the knob read as dead. Making (1 - fb) geometric
     * instead gives an even ~1.33x per 10 clicks: 0.65, 0.90, 1.23 ... 12.1 s.
     *
     * (1 - fb) = 0.30 * exp(-2.744 * timeN), and exp() is a helper call, so it
     * is evaluated as (exp(-0.343*t))^8 -- a cubic Taylor term small enough to
     * be accurate at u <= 0.343, then three squarings. Multiplies only; max
     * error vs a true exp is 1.2e-4 in fb. */
    float u = 0.343f * timeN;
    float e = 1.0f - u + 0.5f * u * u - 0.16666667f * u * u * u;
    e = e * e; e = e * e; e = e * e;                   /* ^8 */
    float fb = 1.0f - 0.30f * e;                       /* 0.70 .. ~0.981 */
    fb += enGong * depth * (0.997f - fb);              /* GONG regen -> up to ~0.997 */

    /* --- damping: ROOM uses FREQ; other modes a fixed moderate value --- */
    float damp = 0.35f;
    damp += enRoom * ((0.05f + 0.9f * freq) - damp);   /* ROOM: bright..dark */
    float dampInv = 1.0f - damp;

    /* --- ROOM size, from DEPTH ---
     *
     * Depth is documented at the top of this file as per-mode, with "size" as its
     * job in ROOM. Every other mode used it -- DIGIT for bit depth, PEAK for
     * resonance, GATE for threshold, WAVE for mod depth, GONG for regen -- and
     * ROOM alone never read it, so at Mode 0, which is the DEFAULT, the knob did
     * nothing at all. Emulator sweeps put the output bit-identical across the
     * whole travel at Mode 0 and clearly moving at all five others.
     *
     * Size scales the comb tunings. Shortening the delays packs the echo density
     * tighter and raises the modal pitch, which is what a smaller room does; the
     * Freeverb tunings stay the ratio they are so it stays coherent rather than
     * turning metallic. Only ever a FRACTION of the allocated span, never more,
     * so the reads stay inside the buffer that was sized for full length.
     * Other modes are pinned at 1.0 and behave exactly as before. */
    float sizeN = 1.0f;
    if (mode == 0) sizeN = 0.45f + 0.55f * depth;      /* ROOM: 0.45 .. 1.0 */
    /* A comb is always written over its whole length and read closer behind the write
     * for a smaller room, so no old sound is left lying in the unused end (2.01 played
     * it back on leaving ROOM). A new size is another fixed distance, faded to. */
    if (first) { st->size = sizeN; st->sizeNext = sizeN; }
    if (st->sizeFade >= 1.0f) {
        st->size = st->sizeNext; st->sizeFade = 0.0f;
        for (int c = 0; c < 6; c++) st->tapA[c] = st->tapB[c];
    }
    if (st->sizeFade == 0.0f && (first || sizeN != st->sizeNext)) {
        st->sizeNext = sizeN;
        for (int c = 0; c < 6; c++) {
            uint32_t clen = (uint32_t)(int)((float)(int)st->combLen[c] * sizeN);
            if (clen < 160u) clen = 160u;              /* not a buzzing few samples */
            if (clen > st->combLen[c]) clen = st->combLen[c];
            st->tapB[c] = st->combLen[c] - clen;
            if (first) st->tapA[c] = st->tapB[c];
        }
    }
    int sizing = (st->size != st->sizeNext);
    float sizeStep = sizing ? RM_FADE : 0.0f;

    /* --- DIGIT (FREQ = rate, DEPTH = how coarse): the steps are a share of the
     * reverb's own level, 90 to the peak at Depth 0 and 4 at 100. The two one-pole
     * filters around the sample-hold follow its rate and take the edge off the
     * mirror images, which were as loud as the reverb itself. */
    uint32_t srN = 1u + (uint32_t)(int)(freq * 24.0f);
    float srF = (float)(int)srN;
    float preA  = 3.2f * rm_rcp(srF + 2.2f);           /* 1 at the full rate: no filter */
    float postA = 6.0f * rm_rcp(srF + 5.0f);
    float steps = 90.5f * rm_exp8(-0.39f * depth);
    float lev = st->level;
    if (lev < 0.0005f) lev = 0.0005f;
    float cMul = steps * rm_rcp(lev);
    float cInv = lev * rm_rcp(steps);

    /* --- PEAK/GONG state-variable filter coeffs --- */
    float fc = 80.0f + freq * freq * 6000.0f;          /* PEAK sweep */
    fc += enGong * ((300.0f + freq * 2500.0f) - fc);   /* GONG metallic band */
    float svf_f = 2.0f * rm_sin(fc * 7.1237935e-5f);   /* fc * (pi/44100), no divide */
    /* This filter is stable only while f*f + 2*f*q < 4, and q is 2.0 at Depth 0, so
     * f has to stay under 0.828. Freq 100 used to give 0.839: at Depth 0 or 1 the
     * filter ran away to NaN, and as 0 * NaN is NaN it took every mode down with it
     * until the effect was loaded into clean memory. 0.824 is just above what Freq 99
     * gives, so nothing but Freq 100 changes, by 2%. */
    if (svf_f > 0.824f) svf_f = 0.824f; else if (svf_f < 0.003f) svf_f = 0.003f;
    float svf_q = 2.0f - depth * 1.98f;                /* high depth -> resonance */
    float peakBoost = 1.0f + depth * 6.0f;

    /* --- GATE (FREQ = how short, DEPTH = threshold): keyed by the playing, not by the
     * reverb. Open while the playing is within the threshold of its recent peak, 36 dB
     * at Depth 0 to 6 dB at 100, then held and shut: a full reverb, cut off. */
    float keyPeak = st->keyPeak * 0.99994f;            /* falls 3 dB a second */
    if (st->keyEnv > keyPeak) keyPeak = st->keyEnv;
    st->keyPeak = keyPeak;
    if (keyPeak < 0.004f) keyPeak = 0.004f;
    float gateThr = 0.0158f * rm_exp8(0.4319f * depth) * keyPeak;
    /* DEPTH alone lets anything in after a rest, when there is no recent peak to compare
     * with: a brushed string opened it. THRESH is a level of its own, -56 to -14 dBFS for
     * the note's peak; once open, the gate stays until 6 dB below it. 0 is off, and is what
     * a patch saved before this knob holds. */
    float opens = 0.0f;
    if (thresh > 0.004f) opens = 0.0016f * rm_exp8(0.6045f * thresh);
    float stays = opens * 0.5f;
    float shortN = 1.0f - freq;
    uint32_t holdN = 880u + (uint32_t)(int)(shortN * shortN * 22000.0f);   /* 20 .. 520 ms */
    float gateRel = 0.0045f - 0.0043f * shortN;        /* shuts in 5 .. 110 ms */

    /* --- WAVE params (FREQ = LFO rate, DEPTH = mod depth) --- */
    float lfoInc = (0.2f + freq * 8.0f) * (RM_TWO_PI / 44100.0f);
    float modAmt = depth * 380.0f;
    float waveBase = 600.0f;

    int digit = (st->gain[1] > 0.0f || step[1] > 0.0f);     /* not worked out while it can't be heard */
    if (!digit) st->postLp = 0.0f;

    uint32_t fpd = st->fpd;
    float g0 = st->gain[0], g1 = st->gain[1], g2 = st->gain[2];
    float g3 = st->gain[3], g4 = st->gain[4], g5 = st->gain[5];
    float d0 = step[0], d1 = step[1], d2 = step[2], d3 = step[3], d4 = step[4], d5 = step[5];
    float sizeFade = st->sizeFade;
    float level = st->level, preLp = st->preLp, postLp = st->postLp, shReg = st->shReg;
    uint32_t shCnt = st->shCnt, hold = st->gateHold;
    float env = st->keyEnv, gate = st->gate;

    int f;
    for (f = 0; f < 8; f++) {
        float inL = fxBuf[f];
        float inR = fxBuf[f + 8];
        float in = 0.5f * (inL + inR);

        /* bipolar sub-audible dither keeps the reverb tail above denormals */
        fpd ^= fpd << 13; fpd ^= fpd >> 17; fpd ^= fpd << 5;
        float dz = ((float)(int)(fpd & 0xFFFFu) - 32768.0f) * 3.0e-18f;
        float fin = in * RM_INGAIN + dz;

        /* ---- from one mode, or one size, to the next ---- */
        g0 += d0; g1 += d1; g2 += d2; g3 += d3; g4 += d4; g5 += d5;
        sizeFade += sizeStep;

        /* ---- 6 parallel damped combs ---- */
        float combSum = 0.0f;
        for (int c = 0; c < 6; c++) {
            uint32_t pos = st->combPos[c], len = st->combLen[c];
            float *comb = buf + st->combOff[c];
            uint32_t ia = pos + st->tapA[c]; if (ia >= len) ia -= len;
            float y = comb[ia];
            if (sizing) {
                uint32_t ib = pos + st->tapB[c]; if (ib >= len) ib -= len;
                y += sizeFade * (comb[ib] - y);
            }
            float lp = st->combLp[c] * damp + y * dampInv;
            st->combLp[c] = lp;
            /* linear feedback (Freeverb gain structure); fb < 1 keeps it stable,
             * the input dither keeps it out of denormals -- no per-comb clip so
             * the combs sum to a full-level reverb. */
            comb[pos] = fin + lp * fb;
            pos++;
            if (pos >= len) pos = 0u;
            st->combPos[c] = pos;
            combSum += y;
        }

        /* ---- 3 series allpass diffusers ---- */
        float x = combSum;
        for (int a = 0; a < 3; a++) {
            uint32_t idx = st->allOff[a] + st->allPos[a];
            float bv = buf[idx];
            float out = bv - x;
            buf[idx] = x + bv * 0.5f;
            uint32_t p = st->allPos[a] + 1u;
            if (p >= st->allLen[a]) p = 0u;
            st->allPos[a] = p;
            x = out;
        }
        float wet = x;                                 /* raw reverb (ROOM) */

        /* ---- DIGIT: sample-rate reduce + bitcrush, relative to the reverb's level ---- */
        float aw = rm_abs(wet);
        if (digit) {
            level += (aw - level) * ((aw > level) ? 0.008f : 0.00006f);   /* 3 ms up, 0.4 s down */
            preLp += preA * (wet - preLp);
            shCnt++;
            if (shCnt >= srN) { shReg = preLp; shCnt = 0u; }
            float sh = shReg * cMul;
            if (sh > 400.0f) sh = 400.0f; else if (sh < -400.0f) sh = -400.0f;
            float stepped = (float)((int)(sh + (sh >= 0.0f ? 0.5f : -0.5f))) * cInv;
            postLp += postA * (stepped - postLp) + dz;
        }

        /* ---- PEAK/GONG: resonant state-variable filter ---- */
        float lpS = st->svfLp + svf_f * st->svfBp;
        float hpS = wet - lpS - svf_q * st->svfBp;
        float bpS = st->svfBp + svf_f * hpS;
        if (lpS > -1.0e-25f && lpS < 1.0e-25f) lpS = 0.0f;
        if (bpS > -1.0e-25f && bpS < 1.0e-25f) bpS = 0.0f;
        st->svfLp = lpS; st->svfBp = bpS;
        float wPeak = rm_soft(bpS * peakBoost);

        /* ---- GATE ---- */
        float key = rm_abs(in) + 1.0e-9f;
        env *= 0.99924f;                               /* 30 ms */
        if (key > env) env = key;
        if (hold > 0u) hold--;
        if (env > gateThr && env > (hold > 0u ? stays : opens)) hold = holdN;
        gate += (hold > 0u) ? (1.0f - gate) * 0.02f : -gate * gateRel;
        if (gate < 1.0e-5f) gate = 0.0f;
        float wGate = wet * gate;

        /* ---- WAVE: feed-forward modulated delay on the wet ---- */
        buf[RM_OWAVE + st->wavePos] = wet;
        float d = waveBase + modAmt * (0.5f + 0.5f * rm_sin(st->lfo));
        st->lfo += lfoInc;
        if (st->lfo > RM_TWO_PI) st->lfo -= RM_TWO_PI;
        int di = (int)d;
        float fr = d - (float)di;
        int r0 = (int)st->wavePos - di; if (r0 < 0) r0 += (int)RM_WAVE;
        int r1 = r0 - 1; if (r1 < 0) r1 += (int)RM_WAVE;
        float wWave = buf[RM_OWAVE + r0] * (1.0f - fr) + buf[RM_OWAVE + r1] * fr;
        uint32_t wp = st->wavePos + 1u;
        if (wp >= RM_WAVE) wp = 0u;
        st->wavePos = wp;

        /* ---- GONG: resonant filter path, longer/metallic ---- */
        float wGong = rm_soft(bpS * (peakBoost * 0.7f) + wet * 0.5f);

        /* ---- branchless mode select ---- */
        float character = g0 * wet + g1 * postLp + g2 * wPeak
                        + g3 * wGate + g4 * wWave + g5 * wGong;

        /* one soft-clip on the wet output bounds the self-oscillating modes */
        float wc = rm_soft(character);
        fxBuf[f]     = dry * inL + wetMix * wc;
        fxBuf[f + 8] = dry * inR + wetMix * wc;
    }

    st->fpd = fpd;
    st->gain[0] = g0; st->gain[1] = g1; st->gain[2] = g2;
    st->gain[3] = g3; st->gain[4] = g4; st->gain[5] = g5;
    st->sizeFade = sizeFade;
    st->level = level; st->preLp = preLp; st->postLp = postLp; st->shReg = shReg;
    st->shCnt = shCnt; st->gateHold = hold;
    st->keyEnv = env; st->gate = gate;
}
