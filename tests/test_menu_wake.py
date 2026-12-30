import importlib.util
import pathlib
import unittest

path = pathlib.Path(__file__).resolve().parents[1] / 'erhai-power-watch.py'
spec = importlib.util.spec_from_file_location('watcher', path)
watcher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watcher)

class MenuWakeTests(unittest.TestCase):
    def test_owned_blank(self):
        self.assertTrue(watcher.menu_needs_wake(True, 0, False, True))
    def test_gnome_idle_blank_no_marker(self):
        self.assertTrue(watcher.menu_needs_wake(False, 0, False, False))
    def test_lit_lamp_dead_pipeline(self):
        self.assertTrue(watcher.menu_needs_wake(False, 1600, False, False))
    def test_awake(self):
        self.assertFalse(watcher.menu_needs_wake(False, 1600, True, False))
    def test_external_display_only(self):
        self.assertFalse(watcher.menu_needs_wake(False, 1600, False, True))
    def test_unavailable_data_preserves_old_behavior(self):
        self.assertFalse(watcher.menu_needs_wake(False, None, None, False))

if __name__ == '__main__':
    unittest.main()
