"""LFO and ADSR carry a table of the effects they may move: effect ID, tag, number of knobs and every knob's
maximum (src/custom/common/slotmod_targets.py). An effect whose knobs change leaves the table in the shipped
files behind: LFO 0.04 turned Rooms' six-step Mode through 100 places, and no longer knew Tonic."""
import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src" / "custom" / "common"))
from slotmod_targets import targets  # noqa: E402


class ModulatorTargets(unittest.TestCase):
    def test_shipped_tables_match_the_effects(self):
        now = targets()
        ids = struct.pack(f"<{len(now)}H", *[t[1] for t in now])
        tags = struct.pack(f"<{len(now)}I", *[t[2] for t in now])
        counts = bytes(len(t[3]) for t in now)
        most = [m for t in now for m in t[3] + [0] * (9 - len(t[3]))]
        maxes = struct.pack(f"<{len(most)}H", *most)
        for name in ("LFO", "ADSR"):
            data = (ROOT / "dist" / f"{name}.ZDL").read_bytes()
            for what, table in (("effect IDs", ids), ("tags", tags), ("knob counts", counts), ("knob maxima", maxes)):
                with self.subTest(effect=name, table=what):
                    self.assertTrue(table in data, f"{name}'s {what} are not today's: rebuild src/custom/{name.lower()} after changing an effect")


if __name__ == "__main__":
    unittest.main()
