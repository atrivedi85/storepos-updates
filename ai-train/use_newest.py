"""Switch one skill to the newest trained model that is already in Ollama, without training again.

Use: python use_newest.py id        (Reading IDs; also ledger, hotel, reply)
     python use_newest.py id --back (go back to the plain model)
Made Dec 13 2026: the owner said "switch the new ID reader on" (trivedi-idread from training run 3 won its exam 97.9% to 91.7%).
Changes only the model name in config.json (common.set_config_models). Never prints config.json: it holds the AI key.
"""
import sys

import common
import ollama_tools as ot


def main(argv):
    if not argv or argv[0] not in common.SKILL_INFO:
        common.say("Tell me which skill: " + ", ".join(common.SKILL_INFO))
        return 2
    skill, back = argv[0], "--back" in argv
    info = common.SKILL_INFO[skill]
    if back:
        common.set_config_models({info["config_key"]: ""})
        common.say(info["name"] + ": back to the plain model (" + common.base_model(skill) + ").")
        return 0
    url = common.ollama_url()
    try:
        names = sorted(n for n in ot.list_models(url) if n.split(":")[0] == info["model"] and not n.endswith(":latest"))
    except Exception as e:
        common.say("Ollama did not answer (" + common.plain_error(e) + "). Is it running?")
        return 1
    if not names:
        common.say("No trained " + info["name"] + " model is in Ollama yet. Run 'Train AI.cmd' first.")
        return 1
    newest = names[-1]   # tags are dates (20261203-1227), so the last one is the newest
    before = common.current_model(skill)
    common.set_config_models({info["config_key"]: newest})
    common.say(info["name"] + ": now using " + newest + " (was " + before + "). The AI program picks it up by itself in a few seconds.")
    common.say("To go back: double-click the same file with the word back, or run: python use_newest.py " + skill + " --back")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
