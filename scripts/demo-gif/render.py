"""Draws the recorded terminal frames as PNGs, and the list ffmpeg reads to time them."""

import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/Menlo.ttc"
FALLBACKS = ["/System/Library/Fonts/Apple Symbols.ttf"]
SIZE = 15
CELL_W, CELL_H = 9, 20
PAD = 16
CAPTION_H = 46
GROUND, TEXT = (11, 13, 17), (214, 218, 225)
CAPTION_GROUND, CAPTION_TEXT = (255, 138, 10), (11, 13, 17)

regular = ImageFont.truetype(FONT, SIZE, index=0)
bold = ImageFont.truetype(FONT, SIZE, index=1)
caption_font = ImageFont.truetype(FONT, 17, index=1)
fallbacks = [ImageFont.truetype(f, SIZE) for f in FALLBACKS if Path(f).exists()]
ESCAPE = re.compile(r"\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07]*\x07")


def font_for(char, strong):
    face = bold if strong else regular
    missing = face.getmask("\U0010fffd").getbbox()
    if char.isascii() or face.getmask(char).getbbox() != missing:
        return face
    return fallbacks[0] if fallbacks else face


def cells(line):
    """Splits a line with colour codes into (char, foreground, background, bold, underline)."""
    fg, bg, strong, under, dim, inverse = None, None, False, False, False, False
    at = 0
    for match in [*ESCAPE.finditer(line), None]:
        for char in line[at : match.start() if match else len(line)]:
            f, b = fg or TEXT, bg
            if inverse:
                f, b = b or GROUND, f
            if dim:
                f = tuple((c + g) // 2 for c, g in zip(f, GROUND))
            yield char, f, b, strong, under
        if not match:
            break
        at = match.end()
        if match.group(2) != "m":
            continue
        codes = [int(c or 0) for c in match.group(1).split(";")]
        while codes:
            code = codes.pop(0)
            if code == 0:
                fg, bg, strong, under, dim, inverse = None, None, False, False, False, False
            elif code in (38, 48) and codes and codes[0] == 2:
                colour = tuple(codes[1:4])
                del codes[:4]
                fg, bg = (colour, bg) if code == 38 else (fg, colour)
            elif code == 1:
                strong = True
            elif code == 2:
                dim = True
            elif code == 22:
                strong = dim = False
            elif code in (4, 24):
                under = code == 4
            elif code in (7, 27):
                inverse = code == 7
            elif code == 39:
                fg = None
            elif code == 49:
                bg = None


def shape(draw, char, x, y, colour):
    """Lines and blocks are drawn, not typed, so they join up between rows."""
    mx, my, right, bottom = x + CELL_W // 2, y + CELL_H // 2, x + CELL_W - 1, y + CELL_H - 1
    if char == "─":
        draw.line([x, my, right, my], fill=colour)
    elif char == "│":
        draw.line([mx, y, mx, bottom], fill=colour)
    elif char in "╭╮╰╯":
        end_x = right if char in "╭╰" else x
        end_y = bottom if char in "╭╮" else y
        draw.line([mx, my, end_x, my], fill=colour)
        draw.line([mx, my, mx, end_y], fill=colour)
    elif char == "█":
        draw.rectangle([x, y + 3, right, bottom - 3], fill=colour)
    elif char == "‖":
        for at in (mx - 2, mx + 1):
            draw.rectangle([at, y + 5, at + 1, bottom - 5], fill=colour)
    elif char == "▎":
        draw.rectangle([x, y, x + 2, bottom], fill=colour)
    else:
        return False
    return True


def main(source, target):
    data = json.loads(Path(source).read_text())
    columns, rows = data["size"]["columns"], data["size"]["rows"]
    width = columns * CELL_W + 2 * PAD
    height = rows * CELL_H + 2 * PAD + CAPTION_H
    out = Path(target)
    out.mkdir(parents=True, exist_ok=True)
    listing = []
    for i, frame in enumerate(data["frames"]):
        image = Image.new("RGB", (width, height), GROUND)
        draw = ImageDraw.Draw(image)
        lines = re.sub(r"\x1b\[(?:2J|3J|H)", "", frame["ansi"]).split("\n")
        for row, line in enumerate(lines[:rows]):
            y = PAD + row * CELL_H
            for column, (char, fg, bg, strong, under) in enumerate(cells(line)):
                if column >= columns:
                    break
                x = PAD + column * CELL_W
                if bg:
                    draw.rectangle([x, y, x + CELL_W - 1, y + CELL_H - 1], fill=bg)
                if char != " " and not shape(draw, char, x, y, fg):
                    draw.text((x, y + 2), char, font=font_for(char, strong), fill=fg)
                if under:
                    draw.line([x, y + CELL_H - 2, x + CELL_W - 1, y + CELL_H - 2], fill=fg)
        top = height - CAPTION_H
        draw.rectangle([0, top, width, height], fill=CAPTION_GROUND)
        text = frame["caption"].replace("`", "")
        draw.text((width / 2, top + CAPTION_H / 2), text, font=caption_font, fill=CAPTION_TEXT, anchor="mm")
        image.save(out / f"{i:03}.png")
        listing += [f"file '{i:03}.png'", f"duration {frame['ms'] / 1000:.3f}"]
    # ffmpeg drops the last duration unless the last file is named twice.
    listing.append(listing[-2])
    (out / "frames.txt").write_text("\n".join(listing) + "\n")


if __name__ == "__main__":
    main(*sys.argv[1:3])
