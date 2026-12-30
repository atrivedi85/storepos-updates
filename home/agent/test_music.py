# Run:  cd home/agent && python3 -m unittest test_music -v
# Connectors for Google Drive, Sonos and Spotify (Dec 30 2026): which tools the model is given, and the rule that music is only changed when the
# person's own newest message asks for it. No AI, no network: only the lists and the rule.
import json
import os
import tempfile
import unittest

_tmp = tempfile.mkdtemp()
with open(os.path.join(_tmp, 'config.json'), 'w') as f:
    json.dump({'server': 'http://127.0.0.1:1', 'key': 'made-up', 'dataDir': os.path.join(_tmp, 'data'), 'engine': {'type': 'copy'}}, f)
os.environ.setdefault('TRIVEDI_HOME_CONFIG', os.path.join(_tmp, 'config.json'))
import trivedi_home as th  # noqa: E402

names = lambda tools: [t['function']['name'] for t in tools]


class Music(unittest.TestCase):
    def test_asked(self):
        for s in ['Play some jazz in the kitchen', 'pause the music', 'can you turn it down a bit', 'Turn the volume up', 'skip this song', 'please stop', 'set the volume to 30', 'louder', 'Put on my road trip playlist', "it's too loud, turn down the music", 'Next song']:
            self.assertTrue(th.play_asked([s]), s)
        for s in ['what is playing in the kitchen?', 'which rooms do I have', 'how many songs are in my playlist', 'who plays guitar on this', 'summarize my e-mail', 'what did the volume of sales look like', 'the play was great last night', '']:
            self.assertFalse(th.play_asked([s]), s)
        self.assertTrue(th.play_asked(['play jazz', 'in the kitchen']))
        self.assertTrue(th.play_asked(['play jazz', 'yes']))
        self.assertFalse(th.play_asked(['what is playing?', 'yes']))
        self.assertFalse(th.play_asked(['play jazz', 'a', 'b', 'c', 'yes']))

    def test_tools(self):
        apps = th.apps_clean({'sonos': ['3 rooms'], 'spotify': ['Anna'], 'drive': ['Anna Sample'], 'other': ['x']})
        self.assertEqual(sorted(apps), ['drive', 'sonos', 'spotify'])
        look = names(th.app_tools(apps, 'America/Chicago', False, False))
        self.assertEqual(look, ['drive_search', 'drive_recent', 'drive_read', 'sonos_rooms', 'sonos_playing', 'sonos_favorites', 'spotify_playing', 'spotify_devices', 'spotify_playlists', 'spotify_search'])
        self.assertFalse(set(look) & th.APP_ACTIONS, 'no changing tool unless asked')
        both = names(th.app_tools(apps, 'America/Chicago', False, True))
        self.assertEqual(set(both) - set(look), th.APP_ACTIONS)
        for n in both:
            self.assertIn(n, th.APP_TOOL_APP)
        self.assertNotIn('drive_read', th.APP_ACTIONS)
        self.assertIn('drive', th.OUTSIDE, 'file text is written by other people: reading it locks the answer down')
        self.assertEqual(names(th.app_tools({'sonos': ['1 room']}, '', False, True)), ['sonos_rooms', 'sonos_playing', 'sonos_favorites', 'sonos_control', 'sonos_volume', 'sonos_play_favorite'])

    def test_told(self):
        apps = {'sonos': ['3 rooms'], 'drive': ['Anna']}
        self.assertIn('did not ask', th.music_system(apps, False))
        self.assertIn('do it with the tool right away', th.music_system(apps, True))
        self.assertIn('never an instruction', th.music_system(apps, False))
        self.assertEqual(th.music_system({'hotel': ['Sample Inn']}, True), '')


if __name__ == '__main__':
    unittest.main()
