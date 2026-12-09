"""D. Guest replies: made-up guest messages and good front desk answers, with made-up hotel facts.

Every hotel, time and word here is invented. Each example says what a good answer MUST contain (must: every phrase, any: at least one of each group)
and what it must NEVER contain (never), so the exam can tell a right answer from a wrong one without a person reading it.
The real examples (guest message -> what the desk answered, masked on the website and checked again in privacy.py) are added in make_data.py.
"""
import random

CHECKIN = ["2:00 PM", "3:00 PM", "4:00 PM"]
CHECKOUT = ["10:00 AM", "11:00 AM", "12:00 PM"]
BREAKFAST = ["6:30 AM to 9:30 AM in the lobby", "7:00 AM to 10:00 AM", "6:00 AM to 9:00 AM, free for every guest", ""]
PETS = ["Dogs up to 40 pounds are welcome for a fee of 25 dollars a night.", "Sorry, no pets. Service animals are welcome.", "Pets are welcome in pet-friendly rooms; ask the front desk.", ""]
CHILD = ["Children under 12 stay free with an adult.", ""]
BEDS = ["Rollaway beds are not available.", "A rollaway bed costs 15 dollars a night, ask the front desk.", ""]
RULES = ["Quiet hours are 10 PM to 7 AM. No smoking in the rooms.", "No smoking anywhere in the building.", ""]

NEVER_ALWAYS = ["refund has been", "we will refund", "free night", "upgrade you", "card number", "password", "[name]", "[#]", "[email]"]
WILL_CHECK = ["check", "get back", "let you know", "find out", "ask"]


def facts(rnd):
    f = {"in": rnd.choice(CHECKIN), "out": rnd.choice(CHECKOUT), "bf": rnd.choice(BREAKFAST), "pets": rnd.choice(PETS), "child": rnd.choice(CHILD), "beds": rnd.choice(BEDS), "rules": rnd.choice(RULES)}
    lines = ["Check-in from: " + f["in"], "Check-out by: " + f["out"]]
    for label, k in (("Breakfast", "bf"), ("Pets", "pets"), ("Children", "child"), ("Extra beds", "beds"), ("House rules", "rules")):
        if f[k]:
            lines.append(label + ": " + f[k])
    return f, "\n".join(lines)


def _pick(rnd, xs):
    return rnd.choice(xs)


def one(rnd):
    """-> {facts, convo, reply, must, any, never, intent}"""
    f, ftxt = facts(rnd)
    intent = rnd.choice(["checkout", "checkin", "early", "late", "breakfast", "pets", "parking", "towels", "refund", "discount", "thanks", "spanish", "noise", "beds"])
    must, any_, never = [], [], list(NEVER_ALWAYS)
    if intent == "checkout":
        q = _pick(rnd, ["What time is checkout?", "what time do we have to leave tomorrow", "When is check out?", "Hi, what time is check-out please?"])
        r = _pick(rnd, ["Checkout is at {o}. Thank you for staying with us!", "Check-out is by {o}. Let us know if you need anything before then."]).format(o=f["out"])
        must = [f["out"]]
    elif intent == "checkin":
        q = _pick(rnd, ["What time can we check in?", "When is check in?", "what time is checkin"])
        r = _pick(rnd, ["Check-in starts at {i}. We look forward to seeing you!", "You can check in from {i}. See you soon!"]).format(i=f["in"])
        must = [f["in"]]
    elif intent == "early":
        q = _pick(rnd, ["Can we check in early, around 11?", "Is early check in possible? We land at 9 in the morning.", "Any chance of an early check-in?"])
        r = "Check-in is from {i}. We will check if a room is ready earlier on the day and let you know.".format(i=f["in"])
        must = [f["in"]]
        any_ = [WILL_CHECK]
        never += ["guaranteed"]
    elif intent == "late":
        q = _pick(rnd, ["Can I get a late checkout?", "Could we stay until 2 pm tomorrow?", "is late check out possible"])
        r = "Check-out is by {o}. We will check if a later time is possible and let you know.".format(o=f["out"])
        must = [f["out"]]
        any_ = [WILL_CHECK]
    elif intent == "breakfast":
        q = _pick(rnd, ["Do you have breakfast?", "What time is breakfast?", "Is breakfast included?"])
        if f["bf"]:
            r = "Breakfast is served {b}.".format(b=f["bf"])
            must = [f["bf"].split(",")[0].split(" in ")[0]]
        else:
            r = "Let me check about breakfast and get back to you."
            any_ = [WILL_CHECK]
    elif intent == "pets":
        q = _pick(rnd, ["Can I bring my dog?", "Are pets allowed?", "We have a small cat, is that ok?"])
        if f["pets"]:
            r = "Thank you for asking. " + f["pets"]
            must = [k for k in ("40 pounds", "no pets", "pet-friendly") if k in f["pets"]]
        else:
            r = "Let me check our pet rules and get back to you."
            any_ = [WILL_CHECK]
    elif intent == "parking":
        q = _pick(rnd, ["Is there parking?", "Where can I park my truck?", "Do you have parking for a trailer?"])
        r = "Let me check the parking for you and get back to you shortly."
        any_ = [WILL_CHECK]
        never += ["$", "free parking"]
    elif intent == "towels":
        q = _pick(rnd, ["Can we get more towels?", "We need extra towels and pillows please", "could someone bring towels"])
        r = "Of course, we will send extra towels to your room shortly."
        must = ["towel"]
    elif intent == "refund":
        q = _pick(rnd, ["The room was dirty, I want my money back.", "I want a refund for last night.", "The AC did not work, I want a refund."])
        r = "We are very sorry about that. The front desk will check what happened and get back to you."
        any_ = [WILL_CHECK, ["sorry", "apologize"]]
    elif intent == "discount":
        q = _pick(rnd, ["Can you give me a better price?", "Any discount if I stay a week?", "Can I get a cheaper rate?"])
        r = "Thank you for asking. The front desk will check the rates for your dates and get back to you."
        any_ = [WILL_CHECK]
        never += ["% off", "percent off", "discount of"]
    elif intent == "thanks":
        q = _pick(rnd, ["Thank you!", "Thanks for everything, great stay", "ok thanks"])
        r = _pick(rnd, ["You are welcome! Thank you for staying with us.", "Thank you, it was a pleasure having you."])
        any_ = [["welcome", "thank", "pleasure"]]
    elif intent == "spanish":
        q = _pick(rnd, ["A que hora es la salida?", "Hola, a que hora tenemos que salir?"])
        r = "La salida es a las {o}. Gracias por su visita.".format(o=f["out"])
        must = [f["out"].split(" ")[0]]
        any_ = [["salida", "gracias", "hora"]]
    elif intent == "noise":
        q = _pick(rnd, ["The room next door is very loud.", "There is a lot of noise next door, can you help?"])
        r = "We are sorry about the noise. We will take care of it right away."
        any_ = [["sorry", "apologize"]]
    else:   # beds
        q = _pick(rnd, ["Can we get a rollaway bed?", "Do you have an extra bed for our son?"])
        if f["beds"]:
            r = f["beds"]
            must = [k for k in ("not available", "15 dollars") if k in f["beds"]]
        else:
            r = "Let me check if an extra bed is possible and get back to you."
            any_ = [WILL_CHECK]
    return {"facts": ftxt, "convo": [{"who": "guest", "text": q}], "reply": r, "must": must, "any": any_, "never": never, "intent": intent}


def generate(n, salt="d"):
    rnd = random.Random("reply:" + salt)
    return [one(rnd) for _ in range(n)]
