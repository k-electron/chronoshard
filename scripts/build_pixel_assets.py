#!/usr/bin/env python3
"""
CHRONOSHARD Pixel Art Forge
Generates strictly 26-color indexed pixel art assets:
  - public/assets/sprites.png + public/assets/sprites.json (PixiJS v8 Spritesheet)
  - public/assets/icons.png + src/ui/pixelIcons.ts (UI card/relic/node/element sprites)
  - Contact sheet QA image in artifact scratch folder
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_ASSETS = ROOT / "public" / "assets"
OUT_ICONS_TS = ROOT / "src" / "ui" / "pixelIcons.ts"
OUT_SCRATCH = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "e502e2bf-96c2-438a-91c0-a4ebf0ca6a16/scratch"
)

# Locked 26-Color Palette (strictly enforced on every non-transparent pixel)
PALETTE_HEX = {
    ".": None,          # transparent
    "k": "#110e17",     # 1  Ink / Outline
    "v": "#1b1824",     # 2  Void / Dark Shadow
    "s": "#262333",     # 3  Act 1 Stone Dark
    "S": "#343044",     # 4  Act 1 Stone Mid
    "H": "#48445c",     # 5  Act 1 Stone Light / Bevel
    "m": "#2a191a",     # 6  Act 2 Kiln Dark
    "M": "#3e2422",     # 7  Act 2 Kiln Mid
    "u": "#1a1326",     # 8  Act 3 Vault Dark
    "U": "#2b1f3d",     # 9  Act 3 Vault Mid
    "p": "#1f1c29",     # 10 UI Panel Surface
    "P": "#322e42",     # 11 UI Panel Raised
    "a": "#76708a",     # 12 Ash Mid / Steel
    "w": "#e8e0cf",     # 13 Warm Bone / Cream
    "W": "#fff8eb",     # 14 Crisp Highlight Cream
    "b": "#246b8a",     # 15 Clock Deep Blue
    "c": "#4ec5d4",     # 16 Clock Cyan / Ice
    "C": "#a6f0f0",     # 17 Clock Ice Highlight
    "o": "#9e5a1d",     # 18 Brass Dark / Rust
    "g": "#e69c2e",     # 19 Brass Gold
    "y": "#fae166",     # 20 Force Yellow / Bright Gold
    "f": "#e05828",     # 21 Fire Furnace Orange
    "r": "#d63244",     # 22 Danger Red
    "R": "#ff8589",     # 23 Danger Light Coral
    "e": "#48a842",     # 24 Iron / Shield Green
    "E": "#9de66e",     # 25 Iron Lime Highlight
    "q": "#9b4dca",     # 26 Sniper / Abyss Plum
}

def hex_to_rgba(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)

COL = {k: (hex_to_rgba(v) if v else (0, 0, 0, 0)) for k, v in PALETTE_HEX.items()}
ALLOWED_RGB = {hex_to_rgba(v)[:3] for v in PALETTE_HEX.values() if v is not None}


def new_img(w: int, h: int) -> Image.Image:
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def px(img: Image.Image, x: int, y: int, key: str) -> None:
    if key == ".":
        return
    if 0 <= x < img.width and 0 <= y < img.height:
        img.putpixel((x, y), COL[key])


def rect(img: Image.Image, x0: int, y0: int, x1: int, y1: int, key: str) -> None:
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            px(img, x, y, key)


def outline_image(img: Image.Image, ink_key: str = "k") -> Image.Image:
    """Adds crisp 1px outer outline (4-neighbor) around opaque pixels."""
    w, h = img.size
    out = img.copy()
    ink = COL[ink_key]
    src = img.load()
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] == 0:
                has_n = False
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 0:
                        has_n = True
                        break
                if has_n:
                    dst[x, y] = ink
    return out


def from_grid(rows: list[str], w: int | None = None, h: int | None = None, auto_outline: bool = True) -> Image.Image:
    gh = len(rows)
    gw = max((len(r) for r in rows), default=1)
    cw = w if w is not None else gw
    ch = h if h is not None else gh
    img = new_img(cw, ch)
    ox = (cw - gw) // 2
    oy = (ch - gh) // 2
    for y, row in enumerate(rows):
        for x, ch_key in enumerate(row):
            if ch_key in COL and ch_key != ".":
                px(img, ox + x, oy + y, ch_key)
    return outline_image(img) if auto_outline else img


def scale_nn(img: Image.Image, factor: int) -> Image.Image:
    return img.resize((img.width * factor, img.height * factor), Image.Resampling.NEAREST)


def mirror_x(img: Image.Image) -> Image.Image:
    return img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def draw_ellipse_fill(img: Image.Image, cx: float, cy: float, rx: float, ry: float, key: str) -> None:
    for y in range(img.height):
        for x in range(img.width):
            dx = (x - cx) / max(0.001, rx)
            dy = (y - cy) / max(0.001, ry)
            if dx * dx + dy * dy <= 1.0:
                px(img, x, y, key)


def draw_line(img: Image.Image, x0: int, y0: int, x1: int, y1: int, key: str) -> None:
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    for i in range(steps + 1):
        t = i / steps
        px(img, round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t), key)


def build_sprites() -> dict[str, Image.Image]:
    sp: dict[str, Image.Image] = {}

    # ── PLAYER PILOTS (24x24, 2 walk frames + dash frame) ───────────────────
    # Watchmaker (chronomancer): dark coat, brass goggles, blue chest dial, sidearm
    wm_base = [
        "......oooo......",
        "....ooggoggo....",
        "...ogPccccPgo...",
        "...ogPCWWCPgo...",
        "...oSSggggSSo...",
        "...swwPaaPwws...",
        "..ssbbCCbbSSgg..",
        ".ssPbbWWbbSSygW.",
        ".ssPbbbbbbPogg..",
        ".ssSbbbbbbPSo...",
        "..ssSggggSSs....",
        "..ssSSSSSSss....",
        "..sSS.ss.SSs....",
        "..SS..ss..SS....",
        "..oo......oo....",
    ]
    sp["player_chronomancer_0"] = from_grid(wm_base, 24, 24)
    wm_walk = list(wm_base)
    wm_walk[12] = ".ssS..ss..Ss...."
    wm_walk[13] = ".oo...ss...SS..."
    wm_walk[14] = "...........oo..."
    sp["player_chronomancer_1"] = from_grid(wm_walk, 24, 24)
    wm_dash = [
        "........oooo......",
        "......ooggoggo....",
        ".....ogPCWWCPgo...",
        ".c...ogPccccPgo...",
        "ccc.ssSggggSSoo...",
        ".CCssbbCCbbSSgg...",
        "..cssbbWWbbSSygW..",
        ".cc.sbbbbbbPSoo...",
        "....sSggggSSs.....",
        "...ssSSSSSSss.....",
        "..oo..SS...oo.....",
        "......oo..........",
    ]
    sp["player_chronomancer_dash"] = from_grid(wm_dash, 24, 24)

    # Stoker (pyroclast): welded iron mask, glowing coal pack, heavy boots
    st_base = [
        ".....aaaaaa.....",
        "....aPPPPPPa....",
        "...aPffyffPPa...",
        "...aPffWffPPa...",
        "..ooaPPPPPPa....",
        ".oggSSooooSSf...",
        ".ofgaaooooaafy..",
        ".oggaoffffaaWW..",
        ".ooSSooffooSS...",
        "..ssSooooooSs...",
        "..ssSMMMMMMss...",
        "..sSS.MM.SSs....",
        "..SS..ss..SS....",
        "..oo......oo....",
    ]
    sp["player_pyroclast_0"] = from_grid(st_base, 24, 24)
    st_walk = list(st_base)
    st_walk[11] = ".sSS..MM..Ss...."
    st_walk[12] = ".oo...ss...SS..."
    st_walk[13] = "...........oo..."
    sp["player_pyroclast_1"] = from_grid(st_walk, 24, 24)
    st_dash = [
        ".......aaaaaa.....",
        "......aPPPPPPa....",
        ".f...aPffyffPPa...",
        "fff..aPffWffPPa...",
        ".yyoooPPPPPPa.....",
        "..ffgaaooooaafy...",
        ".ff.gaoffffaaWW...",
        "....SSooffooSS....",
        "...ssSMMMMMMss....",
        "..oo..SS...oo.....",
    ]
    sp["player_pyroclast_dash"] = from_grid(st_dash, 24, 24)

    # Ironclad (aegis): domed iron helm, green shield pauldron, bulky armor
    ir_base = [
        "....aEEEEEEa....",
        "...aeeeeeeeea...",
        "...aPPWWWWPPa...",
        "...aPeeeeeePa...",
        "..eeaaaaaaaaaa..",
        ".eEEaSSSSSSaHHe.",
        ".eEEaSPeePSaHEe.",
        ".eEEaSaaaaSaHH..",
        "..eeaSSaaSSaaa..",
        "..ssSaaaaaaSSs..",
        "..ssSSaaaaSSss..",
        "..sSS.ssss.SSs..",
        "..SS..ss...SS...",
        "..aa.......aa...",
    ]
    sp["player_aegis_0"] = from_grid(ir_base, 24, 24)
    ir_walk = list(ir_base)
    ir_walk[11] = ".sSS..ssss..Ss.."
    ir_walk[12] = ".aa...ss...SS..."
    ir_walk[13] = "...........aa..."
    sp["player_aegis_1"] = from_grid(ir_walk, 24, 24)
    ir_dash = [
        "......aEEEEEEa...",
        ".....aeeeeeeeea..",
        ".e...aPPWWWWPPa..",
        "eEE..aPeeeeeePa..",
        ".EEeeaaaaaaaaaa..",
        "..eEEaSSSSSSaHHe.",
        "..eEEaSPeePSaHEe.",
        "..eeaSSaaSSaaa...",
        "..ssSaaaaaaSSs...",
        ".aa..SS...aa.....",
    ]
    sp["player_aegis_dash"] = from_grid(ir_dash, 24, 24)

    # ── 12 REGULAR / ELITE ENEMIES (chunky 12-16px tall inside 20-26px frames) ─
    # 1. Tick-Mite (acolyte) - brass beetle 20x20
    tm0 = [
        "...oo....oo...",
        "..oggggggggo..",
        ".ogggyyyygggo.",
        ".ogggrWWgggro.",
        "ogggrRRRRRgggo",
        "oggggrRRrggggo",
        "ooogggggggggoo",
        ".oSSooooooSSo.",
        ".oo..oo.oo..oo",
        "oo...oo.oo...o",
    ]
    tm1 = [
        "..oo......oo..",
        "..oggggggggo..",
        ".ogggyyyygggo.",
        ".ogggrWWgggro.",
        "ogggrRRRRRgggo",
        "oggggrRRrggggo",
        "ooogggggggggoo",
        "ooSSooooooSSoo",
        ".o..oo...oo..o",
        "....o.....o...",
    ]
    sp["enemy_acolyte_0"] = from_grid(tm0, 20, 20)
    sp["enemy_acolyte_1"] = from_grid(tm1, 20, 20)

    # 2. Rail-Eye (sniper) - plum tripod turret 22x22
    re0 = [
        "....qqqqqq....",
        "...qPPWWPPq...",
        "..qPRRWWPRPq..",
        "..qPRrrrrRPq..",
        "..qPPPRRPPPq..",
        "...qqqqqqqq...",
        "...aaPPPPaa...",
        "..aa..aa..aa..",
        ".aa...aa...aa.",
        "aa....aa....aa",
        "SS...SSSS...SS",
    ]
    re1 = [
        "....qqqqqq....",
        "...qWWWWWWq...",
        "..qPRRWWPRPq..",
        "..qPRyyyyRPq..",
        "..qPPPRRPPPq..",
        "...qqqqqqqq...",
        "...aaPPPPaa...",
        "..a...aa...a..",
        ".aa...aa...aa.",
        "aa...aaaa...aa",
        "SS...SSSS...SS",
    ]
    sp["enemy_sniper_0"] = from_grid(re0, 22, 22)
    sp["enemy_sniper_1"] = from_grid(re1, 22, 22)

    # 3. Boar-Bot (charger) - horned crimson mech 24x24
    bb0 = [
        "WW...oooooo...WW",
        "WW..oRRRRRRo..WW",
        ".WWoorrrrrrooWW.",
        "..ooRRrrrrRRoo..",
        "..oPrrWWWWrrPo..",
        "..oPrrWrrWrrPo..",
        "..oPrrrrrrrrPo..",
        "...oSSaaaaSSo...",
        "..ssSSaaaaSSss..",
        "..ssSS.ss.SSss..",
        "..oo...ss...oo..",
    ]
    bb1 = [
        "WW..oooooooo..WW",
        "WW.oRRRRRRRRo.WW",
        ".WWorrrrrrrroWW.",
        "..ooRRrrrrRRoo..",
        "..oPrrWWWWrrPo..",
        "..oPrrryyrPrPo..",
        "..oPrrrrrrrrPo..",
        "..ssSSaaaaSSss..",
        ".ssSS..aa..SSss.",
        ".oo....ss....oo.",
    ]
    sp["enemy_charger_0"] = from_grid(bb0, 24, 24)
    sp["enemy_charger_1"] = from_grid(bb1, 24, 24)

    # 4. Slag-Toad (mortar) - furnace frog 24x24
    st0 = [
        "...ff......ff...",
        "..oWWo.oo.oWWo..",
        ".ooWWoooooooWWo.",
        ".oMMMMMMMMMMMMo.",
        "oMMfffyyyyfffMMo",
        "oMffyyWWWWyyffMo",
        "oMfffyyyyyyfffMo",
        "oMMffffffffffMMo",
        ".ooMMMMMMMMMMoo.",
        ".oo.SSooooSS.oo.",
        "oo..oo....oo..oo",
    ]
    st1 = [
        "..oWWo.ff.oWWo..",
        ".ooWWofyyfoWWoo.",
        ".oMMMMMMMMMMMMo.",
        "oMMfffWWWWfffMMo",
        "oMffyyWWWWyyffMo",
        "oMfffyyyyyyfffMo",
        "oMMffffffffffMMo",
        ".ooMMMMMMMMMMoo.",
        "oo..SSooooSS..oo",
        "o...oo....oo...o",
    ]
    sp["enemy_mortar_0"] = from_grid(st0, 24, 24)
    sp["enemy_mortar_1"] = from_grid(st1, 24, 24)

    # 5. Mirror-Jack (prism) - crested cyan sentinel 24x24
    mj0 = [
        "......CC......",
        ".....cWWc.....",
        "....ccCCcc....",
        "...bbCWWCbb...",
        "..bcCWWWWCcb..",
        ".bbcCCRRCCcbb.",
        ".bbcCRWWRCcbb.",
        ".bbcCCCCCCcbb.",
        "..bbccPPccbb..",
        "...aaPPPPaa...",
        "..aaPP..PPaa..",
        "..SS......SS..",
    ]
    mj1 = [
        ".....CCCC.....",
        "....ccWWcc....",
        "...bbCWWCbb...",
        "..bcCWWWWCcb..",
        ".bbcCCCCCCcbb.",
        ".bbcCRWWRCcbb.",
        ".bbcCCCCCCcbb.",
        "..bbccPPccbb..",
        "..aPPbbbbPPa..",
        ".aa...bb...aa.",
        ".SS........SS.",
    ]
    sp["enemy_prism_0"] = from_grid(mj0, 24, 24)
    sp["enemy_prism_1"] = from_grid(mj1, 24, 24)

    # 6. Razor-Hound (stalker) - sleek red beast 22x22
    rh0 = [
        "W...........W.",
        "WW..rrrrrr.WW.",
        ".rRrrRRRRrrRr.",
        ".rrrRWWWWrrrr.",
        ".rrrrRRRRrrrr.",
        "..rrrrrrrrrr..",
        "..rRRr..rRRr..",
        ".rr..r..r..rr.",
        "rr...r..r...rr",
    ]
    rh1 = [
        "W..........W..",
        "WW.rrrrrr.WW..",
        ".rRrrRRRRrrRr.",
        ".rrrRWWWWrrrr.",
        ".rrrrRRRRrrrr.",
        "..rrrrrrrrrr..",
        "...rRr..rRr...",
        "..rr.r..r.rr..",
        ".rr..r..r..rr.",
    ]
    sp["enemy_stalker_0"] = from_grid(rh0, 22, 22)
    sp["enemy_stalker_1"] = from_grid(rh1, 22, 22)

    # 7. Loom-Spider (weaver) - plum arachnid 24x24
    ls0 = [
        "a...a.qq.a...a",
        ".a.aaqPPqaa.a.",
        ".aaqqPPPPqqaa.",
        "..qqPPRRPPqq..",
        ".aaqPPWWPPqaa.",
        "a..qqPPPPqq..a",
        "a..aqqqqqqa..a",
        ".a..a.qq.a..a.",
        "a...a.qq.a...a",
    ]
    ls1 = [
        ".a..a.qq.a..a.",
        "a.aaqPPPPqaa.a",
        ".aaqqPRRPqqaa.",
        "..qqPPWWPPqq..",
        ".aaqPPPPPPqaa.",
        "a...qqqqqq...a",
        ".a.a..qq..a.a.",
        "a..a..qq..a..a",
    ]
    sp["enemy_weaver_0"] = from_grid(ls0, 24, 24)
    sp["enemy_weaver_1"] = from_grid(ls1, 24, 24)

    # 8. Rust-Leech (leech) - fanged teal worm 22x22
    rl0 = [
        "..WWWWWW....",
        ".WRRRRRRb...",
        "bbRrrWrrbb..",
        "bbccccccbbb.",
        ".bbcCCCCbbb.",
        "..bbccccbbb.",
        "...bbCCCbbb.",
        "....bbbbbbb.",
        ".....bbbbb..",
        "......bbb...",
    ]
    rl1 = [
        ".WWWWWW.....",
        "WRRRRRRbb...",
        "bRrrWrrbbb..",
        "bbccccccbbb.",
        "..bcCCCCbbb.",
        "...bccccbbb.",
        "...bbCCCbbb.",
        "...bbbbbbb..",
        "..bbbbbb....",
        "..bbb.......",
    ]
    sp["enemy_leech_0"] = from_grid(rl0, 22, 22)
    sp["enemy_leech_1"] = from_grid(rl1, 22, 22)

    # 9. Riot-Crab (bulwark) - green shield mech 26x26
    rc0 = [
        "EEE...aaaa...EEE",
        "eEE..aSSSSa..EEe",
        "eEE.aSSWWSSa.EEe",
        "eEE.aSSrrSSa.EEe",
        "eEE.aSSRRSSa.EEe",
        "eee.aaaaaaaa.eee",
        "..eEEaaaaaaEEe..",
        "..ee..oooo..ee..",
        ".ee...oooo...ee.",
        ".ee...o..o...ee.",
    ]
    rc1 = [
        "EEE..aaaaaa..EEE",
        "eEE.aSSSSSSa.EEe",
        "eEE.aSSWWSSa.EEe",
        "eEE.aSSrrSSa.EEe",
        "eEE.aSSRRSSa.EEe",
        "eee.aaaaaaaa.eee",
        ".eeEEaaaaaaEEee.",
        ".ee...oooo...ee.",
        "ee...oo..oo...ee",
    ]
    sp["enemy_bulwark_0"] = from_grid(rc0, 26, 26)
    sp["enemy_bulwark_1"] = from_grid(rc1, 26, 26)

    # 10. Clay-Cell (splitter) - cracked cyan pod 24x24
    cc0 = [
        "....cccccc....",
        "..ccCCCCCCcc..",
        ".cCCCbWWbCCCc.",
        ".cCCbbkkbbCCc.",
        "ccCbCkCCkCbCcc",
        "ccCCbkkkkbCCcc",
        ".cCCbkCCkbCCc.",
        ".cCCCbbbbCCCc.",
        "..ccCCCCCCcc..",
        "....cccccc....",
    ]
    cc1 = [
        "...cccccccc...",
        ".ccCCCCCCCCcc.",
        "cCCCbbWWbbCCCc",
        "cCCbbkbbkbbCCc",
        "cbCCkkCCkkCCbc",
        "cCCbbkbbkbbCCc",
        ".cCCbkCCkbCCc.",
        ".ccCCCCCCCCcc.",
        "...cccccccc...",
    ]
    sp["enemy_splitter_0"] = from_grid(cc0, 24, 24)
    sp["enemy_splitter_1"] = from_grid(cc1, 24, 24)

    # 11. Bell-Tower (conduit) - iron bell pylon 24x24
    bt0 = [
        ".....gggg.....",
        "......yy......",
        "....aqqqqa....",
        "...aqWWWWqa...",
        "..aqPPRRPPqa..",
        "..aqPWWWWPqa..",
        "..aqqPPPPqqa..",
        ".aqqqqqqqqqqa.",
        "aaPPggggggPPaa",
        "SS..oWWWWo..SS",
        "SS...oooo...SS",
    ]
    bt1 = [
        ".....yyyy.....",
        "......WW......",
        "....aqqqqa....",
        "...aqWWWWqa...",
        "..aqPPWWPPqa..",
        "..aqPyyyyPqa..",
        "..aqqPPPPqqa..",
        ".aqqqqqqqqqqa.",
        "aaPPyyyyyyPPaa",
        "SS...yyyy...SS",
        "SS...oWWo...SS",
    ]
    sp["enemy_conduit_0"] = from_grid(bt0, 24, 24)
    sp["enemy_conduit_1"] = from_grid(bt1, 24, 24)

    # 12. Scrap-Imp (shardling) - spiky gremlin 16x16
    si0 = [
        ".CC...CC.",
        "ccCCCCCcc",
        "cCWWWWWcc",
        "cCrRRRrcC",
        "ccCrrrCcc",
        ".cccCccc.",
        ".cc...cc.",
        ".c.....c.",
    ]
    si1 = [
        "CC.....CC",
        "ccCCCCCcc",
        "cCWWWWWcc",
        "cCrRRRrcC",
        "ccCrrrCcc",
        ".cccCccc.",
        "cc.....cc",
    ]
    sp["enemy_shardling_0"] = from_grid(si0, 16, 16)
    sp["enemy_shardling_1"] = from_grid(si1, 16, 16)

    # ── 3 ACT BOSSES (48x48, 2 frames each) ─────────────────────────────────
    def build_horologist(phase_shift: bool) -> Image.Image:
        img = new_img(48, 48)
        # Crown
        rect(img, 14, 4, 33, 9, "g")
        for x in (14, 19, 24, 29, 33):
            rect(img, x, 2, x + 1, 5, "y")
        # Outer gear ring & body
        draw_ellipse_fill(img, 23.5, 24, 15, 16, "o")
        draw_ellipse_fill(img, 23.5, 24, 13, 14, "g")
        draw_ellipse_fill(img, 23.5, 24, 10, 11, "w")
        # Clock ticks
        for deg in range(0, 360, 30):
            rad = math.radians(deg)
            tx = round(23.5 + math.cos(rad) * 8.5)
            ty = round(24 + math.sin(rad) * 9.5)
            px(img, tx, ty, "p")
        # Glowing cyan core / hands
        if not phase_shift:
            draw_line(img, 23, 24, 23, 15, "b")
            draw_line(img, 24, 24, 31, 20, "r")
        else:
            draw_line(img, 23, 24, 29, 16, "r")
            draw_line(img, 24, 24, 17, 29, "b")
        rect(img, 22, 22, 25, 25, "c")
        rect(img, 23, 23, 24, 24, "W")
        # Massive shoulder pauldrons & gauntlets
        rect(img, 4, 14, 10, 26, "S")
        rect(img, 5, 15, 9, 25, "a")
        rect(img, 6, 17, 8, 22, "c")
        rect(img, 37, 14, 43, 26, "S")
        rect(img, 38, 15, 42, 25, "a")
        rect(img, 39, 17, 41, 22, "c")
        # Floating clock hand blades
        dy = 0 if not phase_shift else -2
        rect(img, 2, 28 + dy, 8, 38 + dy, "b")
        rect(img, 4, 29 + dy, 6, 37 + dy, "C")
        rect(img, 39, 28 - dy, 45, 38 - dy, "b")
        rect(img, 41, 29 - dy, 43, 37 - dy, "C")
        # Base skirt
        rect(img, 14, 38, 33, 43, "o")
        rect(img, 16, 39, 31, 42, "g")
        return outline_image(img)

    sp["enemy_boss_archon_0"] = build_horologist(False)
    sp["enemy_boss_archon_1"] = build_horologist(True)

    def build_kiln_king(phase_shift: bool) -> Image.Image:
        img = new_img(48, 48)
        # Twin smokestacks
        rect(img, 9, 4, 15, 14, "S")
        rect(img, 10, 5, 14, 13, "a")
        rect(img, 32, 4, 38, 14, "S")
        rect(img, 33, 5, 37, 13, "a")
        if phase_shift:
            rect(img, 10, 1, 14, 3, "f")
            rect(img, 33, 1, 37, 3, "y")
        else:
            rect(img, 11, 2, 13, 3, "y")
            rect(img, 34, 2, 36, 3, "f")
        # Riveted furnace hull
        rect(img, 7, 12, 40, 38, "M")
        rect(img, 9, 14, 38, 36, "o")
        rect(img, 10, 15, 37, 25, "S")
        # Fiery eyes
        rect(img, 14, 17, 19, 20, "f")
        rect(img, 15, 18, 18, 19, "y")
        rect(img, 28, 17, 33, 20, "f")
        rect(img, 29, 18, 32, 19, "y")
        # Molten jaw grate
        rect(img, 12, 26, 35, 35, "f")
        rect(img, 14, 28, 33, 33, "y" if phase_shift else "g")
        for gx in (16, 20, 24, 28, 32):
            rect(img, gx, 26, gx + 1, 35, "k")
        # Heavy piston fists
        rect(img, 2, 20, 7, 34, "H")
        rect(img, 3, 22, 6, 32, "f")
        rect(img, 40, 20, 45, 34, "H")
        rect(img, 41, 22, 44, 32, "f")
        # Treads
        rect(img, 9, 38, 19, 44, "p")
        rect(img, 28, 38, 38, 44, "p")
        rect(img, 11, 40, 17, 42, "a")
        rect(img, 30, 40, 36, 42, "a")
        return outline_image(img)

    sp["enemy_boss_colossus_0"] = build_kiln_king(False)
    sp["enemy_boss_colossus_1"] = build_kiln_king(True)

    def build_zero_hour(phase_shift: bool) -> Image.Image:
        img = new_img(48, 48)
        # Orbiting brass halo segments
        for deg in range(0, 360, 45):
            rad = math.radians(deg + (22 if phase_shift else 0))
            ox = round(23.5 + math.cos(rad) * 18)
            oy = round(23.5 + math.sin(rad) * 18)
            rect(img, ox - 2, oy - 2, ox + 2, oy + 2, "g" if deg % 90 == 0 else "q")
            px(img, ox, oy, "y")
        # Abyssal skull/timepiece
        draw_ellipse_fill(img, 23.5, 22, 13, 14, "U")
        draw_ellipse_fill(img, 23.5, 21, 11, 11, "q")
        draw_ellipse_fill(img, 23.5, 22, 8, 8, "v")
        # Cracked bright eyes
        rect(img, 16, 18, 20, 22, "R" if phase_shift else "r")
        rect(img, 17, 19, 19, 21, "W")
        rect(img, 27, 18, 31, 22, "R" if phase_shift else "r")
        rect(img, 28, 19, 30, 21, "W")
        # Lower jaw fangs
        rect(img, 17, 30, 30, 36, "w")
        for x in (19, 22, 25, 28):
            rect(img, x, 31, x + 1, 35, "k")
        # Hourglass forehead mark
        rect(img, 21, 11, 26, 12, "y")
        rect(img, 22, 13, 25, 14, "y")
        rect(img, 21, 15, 26, 16, "y")
        return outline_image(img)

    sp["enemy_boss_singularity_0"] = build_zero_hour(False)
    sp["enemy_boss_singularity_1"] = build_zero_hour(True)

    # ── PILLARS (32x36) ─────────────────────────────────────────────────────
    obs = new_img(32, 36)
    rect(obs, 3, 4, 28, 33, "S")
    rect(obs, 3, 2, 28, 13, "H")
    rect(obs, 5, 3, 26, 11, "a")
    rect(obs, 5, 3, 26, 4, "w")
    # Recessed lower face with diagonal armor ribs + brass corner trim
    rect(obs, 4, 14, 27, 32, "s")
    rect(obs, 6, 16, 25, 30, "S")
    draw_line(obs, 7, 17, 14, 24, "H")
    draw_line(obs, 18, 22, 24, 28, "H")
    draw_line(obs, 7, 29, 24, 17, "v")
    rect(obs, 4, 13, 27, 13, "o")
    rect(obs, 4, 12, 27, 12, "g")
    rect(obs, 3, 31, 28, 33, "v")
    for rx, ry in ((6, 6), (24, 6), (7, 17), (23, 17), (7, 27), (23, 27)):
        rect(obs, rx, ry, rx + 1, ry + 1, "k")
        px(obs, rx, ry, "g" if ry == 6 else "H")
    sp["pillar_obsidian"] = outline_image(obs)

    def make_crystal(damage_stage: int) -> Image.Image:
        img = new_img(32, 36)
        # Tapered faceted ice monolith
        for y in range(2, 33):
            if y < 9:
                t = y - 2
                x0, x1 = 15 - t, 16 + t
            elif y > 28:
                t = y - 28
                x0, x1 = 6 + t, 25 - t
            else:
                x0, x1 = 6, 25
            rect(img, x0, y, x1, y, "b" if x1 - x0 > 10 else "c")
        # Bright left crystal facet & central peak
        for y in range(4, 29):
            x0 = max(8, 15 - (y - 4)) if y < 11 else 8
            x1 = min(15, 16)
            rect(img, x0, y, x1, y, "c")
            if y < 22 and y > 5:
                rect(img, max(x0 + 1, 10), y, min(14, x1 - 1), y, "C")
        rect(img, 14, 5, 16, 12, "W")
        draw_line(img, 16, 3, 16, 30, "W")
        draw_line(img, 17, 3, 17, 30, "b")
        if damage_stage >= 1:
            draw_line(img, 9, 12, 17, 20, "k")
            draw_line(img, 17, 20, 24, 15, "k")
            draw_line(img, 10, 13, 16, 20, "W")
        if damage_stage >= 2:
            draw_line(img, 17, 20, 11, 30, "k")
            draw_line(img, 17, 20, 25, 28, "k")
            rect(img, 19, 4, 25, 11, ".")
        return outline_image(img)

    sp["pillar_crystal_0"] = make_crystal(0)
    sp["pillar_crystal_1"] = make_crystal(1)
    sp["pillar_crystal_2"] = make_crystal(2)

    def make_vent(bright: bool) -> Image.Image:
        img = new_img(32, 36)
        rect(img, 4, 5, 27, 32, "M")
        rect(img, 6, 7, 25, 30, "o")
        rect(img, 8, 10, 23, 26, "f")
        rect(img, 10, 12, 21, 24, "y" if bright else "g")
        for gy in (13, 17, 21):
            rect(img, 8, gy, 23, gy + 1, "k")
        rect(img, 5, 2, 26, 6, "a")
        return outline_image(img)

    sp["pillar_vent_0"] = make_vent(False)
    sp["pillar_vent_1"] = make_vent(True)

    # ── PICKUPS (12x12) ─────────────────────────────────────────────────────
    sp["pickup_gold"] = from_grid([
        "..gg..",
        ".gyyg.",
        "gyWWyg",
        "gyggyg",
        ".gyyg.",
        "..oo..",
    ], 12, 12)
    sp["pickup_heal"] = from_grid([
        "..ee..",
        "..eE..",
        "eeEWee",
        "eeeeee",
        "..ee..",
        "..ee..",
    ], 12, 12)
    sp["pickup_flux"] = from_grid([
        ".aaaa.",
        ".bCCb.",
        ".cWWc.",
        ".cCCc.",
        ".bccb.",
        ".aaaa.",
    ], 12, 12)

    # ── PROJECTILES (10x10 - 14x14) ─────────────────────────────────────────
    sp["proj_chrono"] = from_grid([
        "...cc..",
        ".ccWWC.",
        "bCCCCWc",
        ".ccWWC.",
        "...cc..",
    ], 12, 10)
    sp["proj_pyro"] = from_grid([
        "..ff...",
        ".fyyf..",
        "fyWWyf.",
        ".fyyf..",
        "..ff...",
    ], 12, 10)
    sp["proj_aegis"] = from_grid([
        "..eee..",
        ".eEWEe.",
        "eEWWWEe",
        ".eEWEe.",
        "..eee..",
    ], 12, 10)
    sp["proj_kinetic"] = from_grid([
        "..ggg..",
        ".gyWyg.",
        "gyWWyy.",
        ".gyWyg.",
        "..ggg..",
    ], 12, 10)
    sp["proj_enemy"] = from_grid([
        ".rr.",
        "rWWr",
        "rRRr",
        ".rr.",
    ], 10, 10)
    sp["proj_enemy_heavy"] = from_grid([
        "..rrr..",
        ".rRRRr.",
        "rRWWWRr",
        "rRWWWRr",
        ".rRRRr.",
        "..rrr..",
    ], 14, 14)

    # ── FLOOR TILES (32x32, 3 Acts × 4 seamless variants) ───────────────────
    def make_tile(base_k: str, alt_k: str, seam_k: str, detail_k: str, variant: int) -> Image.Image:
        img = new_img(32, 32)
        rect(img, 0, 0, 31, 31, base_k)
        # Beveled flagstone pattern (seamless!)
        rect(img, 0, 0, 31, 0, seam_k)
        rect(img, 0, 16, 31, 16, seam_k)
        rect(img, 0, 0, 0, 16, seam_k)
        rect(img, 16, 16, 16, 31, seam_k)
        # Subtle highlight bevel under horizontal seams
        rect(img, 1, 1, 30, 1, alt_k)
        rect(img, 1, 17, 15, 17, alt_k)
        rect(img, 17, 17, 30, 17, alt_k)
        if variant == 1:
            # Tiny stone crack
            draw_line(img, 7, 5, 12, 11, seam_k)
            draw_line(img, 12, 11, 10, 14, seam_k)
            px(img, 24, 24, alt_k)
            px(img, 25, 25, alt_k)
        elif variant == 2:
            # Recessed grate / vent plate
            rect(img, 20, 4, 28, 12, seam_k)
            for gy in (5, 8, 11):
                rect(img, 21, gy, 27, gy, detail_k)
            rect(img, 5, 22, 8, 25, alt_k)
        elif variant == 3:
            # Corner rivets & moss/ember speck
            for rx, ry in ((3, 3), (28, 3), (3, 28), (28, 28)):
                px(img, rx, ry, seam_k)
            px(img, 11, 23, detail_k)
            px(img, 12, 23, alt_k)
        return img

    for v in range(4):
        sp[f"tile_act1_{v}"] = make_tile("s", "S", "v", "H", v)
        sp[f"tile_act2_{v}"] = make_tile("m", "M", "k", "o", v)
        sp[f"tile_act3_{v}"] = make_tile("u", "U", "k", "P", v)

    # ── DECALS (24x24, no outline) ──────────────────────────────────────────
    d0 = new_img(24, 24)
    draw_ellipse_fill(d0, 11.5, 11.5, 8, 6, "k")
    draw_ellipse_fill(d0, 11.5, 11.5, 5, 3.5, "v")
    for x, y in ((4, 9), (19, 13), (8, 4), (16, 19)):
        px(d0, x, y, "k")
    sp["decal_scorch_0"] = d0

    d1 = new_img(24, 24)
    draw_ellipse_fill(d1, 11.5, 11.5, 7, 7, "k")
    draw_line(d1, 3, 12, 20, 11, "k")
    draw_line(d1, 12, 3, 11, 20, "k")
    draw_ellipse_fill(d1, 11.5, 11.5, 3, 3, "m")
    sp["decal_scorch_1"] = d1

    # ── TORCH (16x24, Title diorama prop) ───────────────────────────────────
    sp["prop_torch_0"] = from_grid([
        "....yy....",
        "...fyyy...",
        "..ffyWWf..",
        ".ffyyWWff.",
        ".ffgyyyff.",
        ".ffggggff.",
        "aaaaaaaaaa",
        ".aPPPPPPa.",
        "..aSSSSa..",
        "...aSSa...",
        "...aSSa...",
        "..aSSSSa..",
        ".aaaaaaaa.",
    ], 16, 24)
    sp["prop_torch_1"] = from_grid([
        "...yy.....",
        "..fyyyf...",
        "..fyWWff..",
        ".ffyyWWff.",
        ".ffyyyggf.",
        ".ffggggff.",
        "aaaaaaaaaa",
        ".aPPPPPPa.",
        "..aSSSSa..",
        "...aSSa...",
        "...aSSa...",
        "..aSSSSa..",
        ".aaaaaaaa.",
    ], 16, 24)

    return sp


def build_ui_icons() -> tuple[dict[str, Image.Image], dict[str, Image.Image], dict[str, Image.Image], dict[str, Image.Image], Image.Image]:
    """Creates all 36 card illustrations (24x16), 30 relic icons (16x16), 6 map nodes (16x16), 4 element badges (8x8), and 32x32 crest."""

    def card(rows: list[str], bg: str = "v") -> Image.Image:
        img = new_img(24, 16)
        rect(img, 0, 0, 23, 15, bg)
        fg = from_grid(rows, 24, 16, auto_outline=True)
        img.alpha_composite(fg)
        return img

    cards: dict[str, Image.Image] = {}
    cards["shard_bolt"] = card([
        "..........cc..",
        ".bbcccccccWWC.",
        "bbCCCCWWWWWWWC",
        ".bbcccccccWWC.",
        "..........cc..",
    ], "s")
    cards["time_splinter"] = card([
        "........cc..",
        ".....ccWWC..",
        "bbbccCCCC...",
        "bbCWWWWWWC..",
        "bbbccCCCC...",
        ".....ccWWC..",
        "........cc..",
    ], "s")
    cards["prism_lance"] = card([
        "ccCWWWWWWWWWWC",
        "bbCCCCCCCCCCWb",
        "bbccccccccccbb",
        "..b..c..C..c..",
    ], "v")
    cards["ricochet_prism"] = card([
        "HH..c..HH..",
        "HH.cWc.HH..",
        "HHcC.CcHH..",
        "..c...c..cC",
        "cWc...cWcCW",
    ], "s")
    cards["stasis_snare"] = card([
        "...cccccc...",
        ".ccCWWWWCcc.",
        "cCWbb..bbWCc",
        "cCWbCCCCbWCc",
        ".ccCWWWWCcc.",
        "...cccccc...",
    ], "s")
    cards["chrono_step"] = card([
        ".cc..aaaa..",
        "cCC.aSSSSa.",
        ".cc..aSSa..",
        "....aCCCCa.",
        "...aaWWWWaa",
    ], "s")
    cards["fracture_wave"] = card([
        "......C.....",
        "...ccWWcc...",
        ".bbCCkkCCbb.",
        "bbCCkWWkCCbb",
        ".bbCkkkkCbb.",
    ], "v")
    cards["temporal_surge"] = card([
        ".ggyyyyyygg.",
        ".g.cWWWWc.g.",
        "...ccCCcc...",
        "....cWWc....",
        "...ccCCcc...",
        ".g.cWWWWc.g.",
        ".ggyyyyyygg.",
    ], "s")
    cards["chronoshard_nova"] = card([
        "...c..W..c...",
        "..CCcWWWcCC..",
        ".cWWCCCCCCWc.",
        "cWWWWWWWWWWWc",
        ".cWWCCCCCCWc.",
        "..CCcWWWcCC..",
        "...c..W..c...",
    ], "v")
    cards["cinder_shot"] = card([
        "........ff..",
        ".oofffffyyf.",
        "offyyyyyWWyf",
        ".oofffffyyf.",
        "........ff..",
    ], "m")
    cards["flame_sweep"] = card([
        "......fff...",
        "....ffyyyff.",
        "..ffyyyWWyyf",
        ".fyyyWWWWyyf",
        ".fyyffffyyf.",
        "..oo....oo..",
    ], "m")
    cards["ember_volley"] = card([
        ".......ffy..",
        "....ffyyyy..",
        ".offfffWWy..",
        "..ffyyyyyy..",
        "......ffyy..",
    ], "m")
    cards["pyre_mine"] = card([
        "....fyyf....",
        "..aaPPPPaa..",
        ".aPPffffPPa.",
        ".aPPfWWfPPa.",
        "..aaPPPPaa..",
        "..oo....oo..",
    ], "m")
    cards["solar_beam"] = card([
        "ffyyyyyyyyyy",
        "ooWWWWWWWWWW",
        "ffyyyyyyyyyy",
        "..f..y..W..y",
    ], "m")
    cards["meteor_dash"] = card([
        "ff..ooo.....",
        ".yyoMMMoo...",
        "fWWoMffMMy..",
        ".yyoMffWWy..",
        "ff..oooo....",
    ], "m")
    cards["ignition_nova"] = card([
        "...f..y..f...",
        "..fyyfWfyff..",
        ".fyWWyyyyWWf.",
        "fyWWWWWWWWWWf",
        ".fyWWyyyyWWf.",
        "..fyyfWfyff..",
        "...f..y..f...",
    ], "m")
    cards["blood_furnace"] = card([
        "..rr..rr...",
        ".rRRrrRRr..",
        "rRffyyffRr.",
        "rRffWWffRr.",
        ".rRffffRr..",
        "..rrRRrr...",
        "...rrrr....",
    ], "m")
    cards["supernova_edict"] = card([
        ".gg..WW..gg.",
        "..yffWWffy..",
        ".ffyyWWyyff.",
        "WWyyyyyyyyWW",
        ".ffyyWWyyff.",
        "..yffWWffy..",
        ".gg..WW..gg.",
    ], "m")
    cards["bastion_pulse"] = card([
        "..eEEEEEEe..",
        ".eEeeeeeeEe.",
        ".eEeWWWWEEe.",
        ".eEeWEEWEEe.",
        "..eEeeeeEe..",
        "...eeEEee...",
        ".....ee.....",
    ], "s")
    cards["shield_slam"] = card([
        "eEEaSSSSa...",
        "eEEaSWWSa.yy",
        "eEEaSSSSaWWy",
        "eEEaSSSSa.yy",
        "eEEaaaaaa...",
    ], "s")
    cards["aegis_dart"] = card([
        "........ee..",
        ".aaaaeeeWWE.",
        "aaEEEEEWWWWC",
        ".aaaaeeeWWE.",
        "........ee..",
    ], "s")
    cards["ward_nova"] = card([
        "...e..E..e...",
        "..eEEeWeEEe..",
        ".eEWWWWWWWEe.",
        ".eEeEeeeeEe..",
        "..eEEeWeEEe..",
        "...e..E..e...",
    ], "s")
    cards["mend_protocol"] = card([
        "...eeee...",
        "...eEWe...",
        ".eeeEWeb..",
        "eEEWWWWEEe",
        ".eeeEWeb..",
        "...eEWe...",
        "...eeee...",
    ], "s")
    cards["bulwark_charge"] = card([
        "ee...eEEEEEe",
        ".ee..eEWWWEe",
        "EEEe.eEeeeee",
        ".ee..eEEEEEE",
        "ee....eeeeee",
    ], "s")
    cards["prism_barricade"] = card([
        "eEEe.cCCc.eE",
        "eEEe.cWWc.eE",
        "aaaa.bCCb.aa",
        "SSSS.bCCb.SS",
        "aaaa.bbbb.aa",
    ], "s")
    cards["immortal_aegis"] = card([
        "..ggyyyygg..",
        ".geEEEEEEeg.",
        ".geEWWWWEEg.",
        ".geEWggWEEg.",
        "..geEeeEeg..",
        "...ggEEgg...",
        ".....gg.....",
    ], "s")
    cards["cryo_prism"] = card([
        "..C..c..C..",
        ".cWCcWCcWC.",
        "cWWCCCCCCWc",
        ".cWCcWCcWC.",
        "..C..c..C..",
    ], "s")
    cards["shatter_lance"] = card([
        ".c..g..C...",
        "..ccWWCCg..",
        "ccCWWWWWWCg",
        "..ccWWCCg..",
        ".c..g..C...",
    ], "v")
    cards["cinder_catalyst"] = card([
        "...ff..y...",
        "..fyyffyf..",
        ".oMffWWfMo.",
        "..oMMMMMo..",
        "...ooooo...",
    ], "m")
    cards["thermal_arc"] = card([
        "..cc...ff..",
        ".cCCc.fyyf.",
        "cCWWWWWyyf.",
        ".cCCc.fyyf.",
        "..cc...ff..",
    ], "v")
    cards["aegis_reflector"] = card([
        "...eEEEEE..",
        "..eEWWEE...",
        "cc.eEEe..WW",
        "..eEWWEE...",
        "...eEEEEE..",
    ], "s")
    cards["flux_siphon"] = card([
        ".c...cc...c.",
        "cC..cWWc..Cc",
        ".cc.bCCb.cc.",
        "...bbWWbb...",
        "....bbbb....",
    ], "s")
    cards["singularity_mine"] = card([
        "...qqqqqq...",
        "..qPPWWPPq..",
        ".qPqqkkqqPq.",
        ".qPqkWWkqPq.",
        "..qPPWWPPq..",
        "...qqqqqq...",
    ], "u")
    cards["hellfire_fan"] = card([
        "......fff..",
        "...ffyyyf..",
        ".ooyyWWWWf.",
        "...ffyyyf..",
        "......fff..",
    ], "m")
    cards["kinetic_flurry"] = card([
        "..gg.y..gg..",
        ".gyWyy.gyWy.",
        "ggWyy..ggWy.",
        "..gg.y..gg..",
    ], "s")
    cards["prism_overdrive"] = card([
        ".ggyyyyyygg.",
        "gWccWWWWccWg",
        "gWffWWWWffWg",
        ".ggyyyyyygg.",
    ], "u")

    # ── 30 RELIC ICONS (16x16) ──────────────────────────────────────────────
    def relic(rows: list[str]) -> Image.Image:
        return from_grid(rows, 16, 16, auto_outline=True)

    relics: dict[str, Image.Image] = {
        "chrono_quartz": relic([
            "....cc....",
            "...cCCc...",
            "..cCWWCc..",
            "..cCCCCc..",
            "...bCCb...",
            "....bb....",
        ]),
        "cinder_core": relic([
            "...oo.....",
            "..offo....",
            ".ofyyfo...",
            ".ofyWfo...",
            ".offffo...",
            "..oooo....",
        ]),
        "glass_feather": relic([
            "......CC..",
            "....ccWWc.",
            "...cCWWc..",
            "..cCcc....",
            ".bc.......",
            "b.........",
        ]),
        "bastion_anvil": relic([
            ".aaaaaaaa.",
            "aWWWWWWWWa",
            "..aSSSSa..",
            "...aSSa...",
            "..aSSSSa..",
            ".aaaaaaaa.",
        ]),
        "pendulum_weight": relic([
            "....aa....",
            "....aa....",
            "....aa....",
            "...gggg...",
            "..gyWWyg..",
            "..ggyygg..",
            "...oooo...",
        ]),
        "obsidian_edge": relic([
            ".......WW.",
            "......aaW.",
            ".....aaWW.",
            "...aaaa...",
            "..gggg....",
            ".oo..g....",
        ]),
        "fractal_lens": relic([
            "...aaaa...",
            "..acCCCc..",
            ".acCWWCca.",
            ".acCCCCca.",
            "..acCCCc..",
            "...aaaa...",
        ]),
        "ember_prism": relic([
            "...ff.....",
            "..fyyf....",
            ".fyWWyf...",
            ".fyyyyf...",
            "..oooo....",
            "...oo.....",
        ]),
        "aegis_facet": relic([
            "..eeeeee..",
            ".eEWWWWEE.",
            ".eEeeeeEE.",
            "..eEeeEE..",
            "...eeee...",
        ]),
        "echo_dial": relic([
            "..gggggg..",
            ".gwwwwwwg.",
            ".gwwkWWwg.",
            ".gwwkkrwg.",
            ".gwwwwwwg.",
            "..oooooo..",
        ]),
        "blast_mirror": relic([
            "..aaaaaa..",
            ".aCCWWWWa.",
            ".aCCCCWWa.",
            ".abbCCcca.",
            "..aaaaaa..",
        ]),
        "hourglass_heart": relic([
            ".gggggggg.",
            "..cWWWWc..",
            "...ccCc...",
            "....gg....",
            "...gWWg...",
            "..gggggg..",
            ".oooooooo.",
        ]),
        "singularity_shard": relic([
            "...qqqq...",
            "..qPkkPq..",
            ".qPkWWkPq.",
            ".qPkkkkPq.",
            "..qPqqPq..",
            "...qqqq...",
        ]),
        "solar_crown": relic([
            "g..gg..g..",
            "y.gyyg.y..",
            "gyyWWyyg..",
            "gggggggg..",
            "oooooooo..",
        ]),
        "diamond_clock": relic([
            "....gg....",
            "..ggWWgg..",
            ".gcWkwWcg.",
            ".gcWkkWcg.",
            "..ggCCgg..",
            "....oo....",
        ]),
        "sovereign_crest": relic([
            ".g.gg.g...",
            "gygyygyg..",
            ".gRRRRg...",
            ".grWWrgg..",
            "..grrg....",
            "...oo.....",
        ]),
        "reaper_prism": relic([
            "...WWWWWW.",
            "..aaWWWW..",
            ".aa..oo...",
            ".....oo...",
            "....oo....",
            "...oo.....",
        ]),
        "slipstream_ring": relic([
            "..cccccc..",
            ".cC....Cc.",
            "cW..aa..Wc",
            "cC......Cc",
            ".cC....Cc.",
            "..cccccc..",
        ]),
        "phase_greaves": relic([
            "..aaaa....",
            "..aCCa....",
            "..aWWa....",
            "..aCCaaa..",
            ".aCCCCCCa.",
            ".aaaaaaaa.",
        ]),
        "soul_siphon": relic([
            "...aaaa...",
            "....aa....",
            "..eRRRRRe.",
            ".eRRWWRRe.",
            ".eRRRRRRe.",
            "..eeeeee..",
        ]),
        "flux_capacitor": relic([
            "..aa..aa..",
            ".aCCaaCCa.",
            ".aWWCCWWa.",
            ".aCCCCCCa.",
            "..bbbbbb..",
        ]),
        "aegis_loom": relic([
            ".ee.ee.ee.",
            "eEEeEEeEEe",
            ".ee.WW.ee.",
            "eEEeEEeEEe",
            ".ee.ee.ee.",
        ]),
        "reaction_lens": relic([
            "..cc..ff..",
            ".cCC..yyf.",
            ".cWWggWWf.",
            ".cCC..yyf.",
            "..cc..ff..",
        ]),
        "resonance_core": relic([
            "..eeeeee..",
            ".ecCCCCce.",
            "ecCWWWWCce",
            ".ecCCCCce.",
            "..eeeeee..",
        ]),
        "chronometer_gear": relic([
            ".g..gg..g.",
            "..gggggg..",
            "gggwWWwggg",
            "gggwkkwggg",
            "..gggggg..",
            ".o..oo..o.",
        ]),
        "glass_cannon_prism": relic([
            "....cc....",
            "aaaaWWaa..",
            "SSCCCCCCyy",
            "aaaaWWaa..",
            "....cc....",
        ]),
        "pyre_catalyst": relic([
            "...ff.....",
            "..fyf..y..",
            ".fyyyfff..",
            "ffyyWWyyf.",
            ".offfffo..",
        ]),
        "glacial_diadem": relic([
            "c..cc..c..",
            "C.cCCc.C..",
            "ccWWWWcc..",
            "bbbbbbbb..",
        ]),
        "tempo_metronome": relic([
            "....g..y..",
            "...aSg.y..",
            "..aSSgy...",
            "..aSSSa...",
            ".aSSSSSa..",
            ".aaaaaaa..",
        ]),
        "vault_magnet": relic([
            ".rr....rr.",
            ".rR....Rr.",
            ".rr....rr.",
            ".aa....aa.",
            "..aa..aa..",
            "...aaaa...",
        ]),
    }

    # ── 6 MAP NODES (16x16) ─────────────────────────────────────────────────
    nodes: dict[str, Image.Image] = {
        "combat": relic([
            "W.......W.",
            ".a.....a..",
            "..a...a...",
            "...a.a....",
            "..g.W.g...",
            ".o..o..o..",
            "o..o.o..o.",
        ]),
        "elite": relic([
            "W..rrrr..W",
            ".rrRRRRrr.",
            ".rWkrrkWr.",
            ".rrrrrrrr.",
            "..rwkwkr..",
            "..rwwwwr..",
        ]),
        "forge": relic([
            "....yyyy..",
            "...gggg...",
            ".aaaaaaaa.",
            "aWWWWWWWWa",
            "..aSSSSa..",
            ".aaaaaaaa.",
        ]),
        "vault": relic([
            "..gggggg..",
            ".gMMMMMMg.",
            "ggggyygggg",
            "gMMMyyMMMg",
            "gMMMMMMMMg",
            "oooooooooo",
        ]),
        "event": relic([
            "..qqqqqq..",
            ".qPPWWPPq.",
            "qPP.WW.PPq",
            "...WW.....",
            "...aa.....",
            "...WW.....",
        ]),
        "boss": relic([
            "g..gg..g..",
            "y.gyyg.y..",
            "rRRRRRRRr.",
            "rWkrrrrkW.",
            "rrrrrrrrr.",
            ".rwwwwwwr.",
            "..oooooo..",
        ]),
    }

    # ── 4 ELEMENT BADGES (8x8) ──────────────────────────────────────────────
    elements: dict[str, Image.Image] = {
        "chrono": from_grid([
            "..cc..",
            ".cWWc.",
            "cCWWCc",
            ".cCCc.",
            "..bb..",
        ], 8, 8, auto_outline=True),
        "pyro": from_grid([
            "..y...",
            ".fyf..",
            "fyWWf.",
            "fffff.",
            ".ooo..",
        ], 8, 8, auto_outline=True),
        "aegis": from_grid([
            "eeeeee",
            "eEWWEE",
            "eEEEEe",
            ".eeee.",
            "..ee..",
        ], 8, 8, auto_outline=True),
        "kinetic": from_grid([
            "..gg..",
            ".gyyg.",
            "gyWWyg",
            ".gyyg.",
            "..oo..",
        ], 8, 8, auto_outline=True),
    }

    # ── TITLE CREST (32x32) ─────────────────────────────────────────────────
    crest = new_img(32, 32)
    rect(crest, 5, 2, 26, 5, "g")
    rect(crest, 7, 3, 24, 4, "y")
    rect(crest, 5, 26, 26, 29, "g")
    rect(crest, 7, 27, 24, 28, "o")
    # Hourglass glass outline & sand
    for y in range(6, 16):
        inset = (y - 6) * 1
        rect(crest, 8 + inset, y, 23 - inset, y, "c" if y > 11 else "b")
        rect(crest, 10 + inset, y, 13 + inset // 2, y, "C")
    for y in range(16, 26):
        inset = (25 - y)
        rect(crest, 8 + inset, y, 23 - inset, y, "y" if y > 20 else "g")
    rect(crest, 15, 14, 16, 19, "W")
    crest = outline_image(crest)

    return cards, relics, nodes, elements, crest


def pack_atlas(items: dict[str, Image.Image], pad: int = 2, max_w: int = 512) -> tuple[Image.Image, dict]:
    """Simple shelf packer with transparent padding."""
    sorted_items = sorted(items.items(), key=lambda kv: (-kv[1].height, kv[0]))
    placements: dict[str, tuple[int, int, int, int]] = {}
    x = pad
    y = pad
    shelf_h = 0
    used_w = 0

    for name, im in sorted_items:
        w, h = im.size
        if x + w + pad > max_w:
            x = pad
            y += shelf_h + pad
            shelf_h = 0
        placements[name] = (x, y, w, h)
        x += w + pad
        used_w = max(used_w, x)
        shelf_h = max(shelf_h, h)

    total_h = y + shelf_h + pad
    # Power-of-two friendly width
    atlas_w = 1
    while atlas_w < used_w:
        atlas_w *= 2
    atlas_h = total_h

    sheet = new_img(atlas_w, atlas_h)
    frames_json = {}
    for name, (px_, py_, w, h) in placements.items():
        sheet.paste(items[name], (px_, py_))
        frames_json[name] = {
            "frame": {"x": px_, "y": py_, "w": w, "h": h},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h},
            "sourceSize": {"w": w, "h": h},
            "anchor": {"x": 0.5, "y": 0.5},
        }

    meta = {
        "app": "CHRONOSHARD Pixel Forge",
        "version": "1.0",
        "image": "sprites.png",
        "format": "RGBA8888",
        "size": {"w": atlas_w, "h": atlas_h},
        "scale": "1",
    }
    return sheet, {"frames": frames_json, "meta": meta}


def validate_palette(img: Image.Image, label: str) -> None:
    colors = set()
    opaque = 0
    pix = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = pix[x, y]
            if a > 0:
                opaque += 1
                rgb = (r, g, b)
                if rgb not in ALLOWED_RGB:
                    raise ValueError(f"{label}: unauthorized RGB {rgb} at ({x},{y})")
                colors.add(rgb)
    if opaque == 0:
        raise ValueError(f"{label}: empty alpha channel")
    print(f"QA OK {label}: {img.width}x{img.height}, {len(colors)} palette colors, {opaque} opaque px")


def emit_pixel_icons_ts(icon_meta: dict, sheet_w: int, sheet_h: int) -> None:
    lines = [
        "/* Auto-generated by scripts/build_pixel_assets.py — do not hand-edit. */",
        'import type { ElementType, MapNodeType } from "../sim/types.js";',
        "",
        f"export const ICON_SHEET_W = {sheet_w};",
        f"export const ICON_SHEET_H = {sheet_h};",
        "",
        "type Rect = readonly [x: number, y: number, w: number, h: number];",
        "",
        "const CARD_RECTS: Record<string, Rect> = {",
    ]
    for k, v in sorted(icon_meta["cards"].items()):
        lines.append(f'  "{k}": [{v[0]}, {v[1]}, {v[2]}, {v[3]}],')
    lines.append("};")
    lines.append("")
    lines.append("const RELIC_RECTS: Record<string, Rect> = {")
    for k, v in sorted(icon_meta["relics"].items()):
        lines.append(f'  "{k}": [{v[0]}, {v[1]}, {v[2]}, {v[3]}],')
    lines.append("};")
    lines.append("")
    lines.append("const NODE_RECTS: Record<MapNodeType, Rect> = {")
    for k, v in sorted(icon_meta["nodes"].items()):
        lines.append(f'  {k}: [{v[0]}, {v[1]}, {v[2]}, {v[3]}],')
    lines.append("};")
    lines.append("")
    lines.append("const ELEMENT_RECTS: Record<ElementType, Rect> = {")
    for k, v in sorted(icon_meta["elements"].items()):
        lines.append(f'  {k}: [{v[0]}, {v[1]}, {v[2]}, {v[3]}],')
    lines.append("};")
    c = icon_meta["crest"]
    lines.append(f"const CREST_RECT: Rect = [{c[0]}, {c[1]}, {c[2]}, {c[3]}];")
    lines.extend([
        "",
        "function spriteSpan(rect: Rect, scale: number, cls: string, title = \"\"): string {",
        "  const [x, y, w, h] = rect;",
        "  const sw = w * scale;",
        "  const sh = h * scale;",
        "  const bw = ICON_SHEET_W * scale;",
        "  const bh = ICON_SHEET_H * scale;",
        "  const bx = -(x * scale);",
        "  const by = -(y * scale);",
        "  const titleAttr = title ? ` title=\"${title}\"` : \"\";",
        "  return `<span class=\"px-sprite ${cls}\" aria-hidden=\"true\"${titleAttr} style=\"width:${sw}px;height:${sh}px;background-size:${bw}px ${bh}px;background-position:${bx}px ${by}px\"></span>`;",
        "}",
        "",
        "export function renderCardArtHtml(defId: string, scale = 2): string {",
        "  const rect = CARD_RECTS[defId] ?? CARD_RECTS.shard_bolt;",
        "  if (!rect) return \"\";",
        "  return spriteSpan(rect, scale, \"px-card-art\");",
        "}",
        "",
        "export function renderRelicIconHtml(defId: string, scale = 2): string {",
        "  const rect = RELIC_RECTS[defId] ?? RELIC_RECTS.chrono_quartz;",
        "  if (!rect) return \"\";",
        "  return spriteSpan(rect, scale, \"px-icon\");",
        "}",
        "",
        "export function renderNodeIconHtml(nodeType: MapNodeType, scale = 2): string {",
        "  const rect = NODE_RECTS[nodeType] ?? NODE_RECTS.combat;",
        "  return spriteSpan(rect, scale, \"px-icon\");",
        "}",
        "",
        "export function renderElementIconHtml(element: ElementType, scale = 2): string {",
        "  const rect = ELEMENT_RECTS[element] ?? ELEMENT_RECTS.chrono;",
        "  return spriteSpan(rect, scale, \"px-elem\");",
        "}",
        "",
        "export function renderTitleCrestHtml(scale = 2): string {",
        "  return spriteSpan(CREST_RECT, scale, \"px-crest\");",
        "}",
        "",
    ])
    OUT_ICONS_TS.write_text("\n".join(lines), encoding="utf-8")


def build_contact_sheet(
    sprites: dict[str, Image.Image],
    cards: dict[str, Image.Image],
    relics: dict[str, Image.Image],
    nodes: dict[str, Image.Image],
    elements: dict[str, Image.Image],
    crest: Image.Image,
) -> None:
    OUT_SCRATCH.mkdir(parents=True, exist_ok=True)
    # Draw on dark mid-stone grid so outlines & transparency are easy to inspect
    W, H = 960, 760
    sheet = Image.new("RGBA", (W, H), hex_to_rgba("#1f1c29"))
    draw = ImageDraw.Draw(sheet)

    # Checkerboard subtle background
    for y in range(0, H, 16):
        for x in range(0, W, 16):
            if ((x // 16) + (y // 16)) % 2 == 0:
                draw.rectangle([x, y, x + 15, y + 15], fill=hex_to_rgba("#262333"))

    def paste_row(title: str, items: list[tuple[str, Image.Image]], y_top: int, scale: int, cell_w: int) -> int:
        draw.text((12, y_top), title, fill=hex_to_rgba("#fae166"))
        y = y_top + 18
        x = 12
        row_h = 0
        for name, im in items:
            sc = scale_nn(im, scale)
            if x + max(cell_w, sc.width + 8) > W - 12:
                x = 12
                y += row_h + 18
                row_h = 0
            sheet.alpha_composite(sc, (x, y))
            draw.text((x, y + sc.height + 2), name[:10], fill=hex_to_rgba("#e8e0cf"))
            x += max(cell_w, sc.width + 10)
            row_h = max(row_h, sc.height)
        return y + row_h + 24

    y = 10
    y = paste_row(
        "PILOTS + BOSSES (2x)",
        [(k.replace("player_", "").replace("enemy_boss_", "B_"), sprites[k]) for k in sorted(sprites) if k.startswith("player_") or k.startswith("enemy_boss_")],
        y, 2, 76
    )
    y = paste_row(
        "ENEMIES (2x, frame 0)",
        [(k.replace("enemy_", "").replace("_0", ""), sprites[k]) for k in sorted(sprites) if k.startswith("enemy_") and not k.startswith("enemy_boss_") and k.endswith("_0")],
        y, 2, 74
    )
    y = paste_row(
        "PILLARS + TILES + PICKUPS + TORCH (2x)",
        [(k, sprites[k]) for k in ["pillar_obsidian", "pillar_crystal_0", "pillar_crystal_1", "pillar_crystal_2", "pillar_vent_0", "tile_act1_0", "tile_act1_2", "tile_act2_0", "tile_act3_0", "pickup_gold", "pickup_heal", "pickup_flux", "prop_torch_0"]],
        y, 2, 68
    )
    y = paste_row(
        "SAMPLE CARDS (2x)",
        [(k, cards[k]) for k in ["shard_bolt", "prism_lance", "stasis_snare", "cinder_shot", "flame_sweep", "pyre_mine", "bastion_pulse", "shield_slam", "mend_protocol", "singularity_mine", "thermal_arc", "prism_overdrive"]],
        y, 2, 64
    )
    y = paste_row(
        "SAMPLE RELICS + NODES + ELEMENTS + CREST (2x)",
        [(k, relics[k]) for k in ["chrono_quartz", "cinder_core", "bastion_anvil", "hourglass_heart", "diamond_clock", "solar_crown"]] +
        [(f"N:{k}", nodes[k]) for k in nodes] +
        [(f"E:{k}", elements[k]) for k in elements] +
        [("CREST", crest)],
        y, 2, 58
    )

    out_path = OUT_SCRATCH / "pixel_contact_sheet.png"
    sheet.save(out_path)
    print(f"Saved contact sheet: {out_path}")


def main() -> None:
    OUT_ASSETS.mkdir(parents=True, exist_ok=True)
    sprites = build_sprites()
    cards, relics, nodes, elements, crest = build_ui_icons()

    # Pack PixiJS game atlas
    sprite_atlas, sprite_json = pack_atlas(sprites, pad=2, max_w=512)
    validate_palette(sprite_atlas, "sprites.png")
    sprite_atlas.save(OUT_ASSETS / "sprites.png")
    (OUT_ASSETS / "sprites.json").write_text(json.dumps(sprite_json, indent=2), encoding="utf-8")

    # Pack UI icon atlas
    all_ui: dict[str, Image.Image] = {}
    for k, v in cards.items():
        all_ui[f"card:{k}"] = v
    for k, v in relics.items():
        all_ui[f"relic:{k}"] = v
    for k, v in nodes.items():
        all_ui[f"node:{k}"] = v
    for k, v in elements.items():
        all_ui[f"elem:{k}"] = v
    all_ui["crest"] = crest

    icon_atlas, icon_json = pack_atlas(all_ui, pad=2, max_w=256)
    validate_palette(icon_atlas, "icons.png")
    icon_atlas.save(OUT_ASSETS / "icons.png")

    icon_meta = {"cards": {}, "relics": {}, "nodes": {}, "elements": {}, "crest": [0, 0, 32, 32]}
    for name, data in icon_json["frames"].items():
        f = data["frame"]
        tup = [f["x"], f["y"], f["w"], f["h"]]
        if name.startswith("card:"):
            icon_meta["cards"][name[5:]] = tup
        elif name.startswith("relic:"):
            icon_meta["relics"][name[6:]] = tup
        elif name.startswith("node:"):
            icon_meta["nodes"][name[5:]] = tup
        elif name.startswith("elem:"):
            icon_meta["elements"][name[5:]] = tup
        elif name == "crest":
            icon_meta["crest"] = tup

    emit_pixel_icons_ts(icon_meta, icon_atlas.width, icon_atlas.height)
    build_contact_sheet(sprites, cards, relics, nodes, elements, crest)
    print(f"Forged {len(sprites)} sprites + {len(cards)} cards + {len(relics)} relics + {len(nodes)} nodes + {len(elements)} elements!")


if __name__ == "__main__":
    main()
