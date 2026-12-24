"""The machine whole: some forty pieces, each its armour and its frame, hung on one another at their joints (./tools.py)."""
import body
import cabin
import frame
import limbs
import tools


def machine(materials):
    """Puts it into the scene. Answers by name each piece's hub, which it turns about, and where that is."""
    parts = [body.hips(), body.belly(), body.chest(), cabin.hatch(), body.neck(), body.head(), body.pack(), body.bells(), limbs.shoulder(), limbs.upper_arm(), limbs.forearm(), limbs.hand(), limbs.thigh(), limbs.shin(), *limbs.foot()]
    seat = tools.Part("cabin", tools.P(tools.MID, 250, 818), "chest")
    cabin.cabin(seat)
    parts.append(seat)
    bones = {p.name: tools.Part(p.name + "-bones", p.pivot, p.name, p.pair) for p in parts}
    frame.add(bones)
    parts += [b for b in bones.values() if any(bm.faces for bm in b.bm.values())]
    return tools.objects(parts, materials)
