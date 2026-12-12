# Nestwork design files

Exported from the design canvas on 13 December 2026: https://claude.ai/artifact/4Jj7xJtfW3Diiy7qbdwuW5

| Folder or file | What it holds |
| --- | --- |
| `png/` | One picture per screen, at twice the drawn size. Look at these first. |
| `html/` | The same screens as plain HTML. Open any file in a browser; fonts are bundled in `html/fonts/`, so they work offline. |
| `source/` | The canvas's own files (`*.dc.html` and `canvas.json`), kept so the canvas can be rebuilt. They need the canvas runtime to display. |
| `tokens.json` | Colours, symbols, ASCII fallbacks, Owlly's frames and layout numbers. The TUI theme is generated from it. |
| `sample-state.json` | The sample story in the designs (repo `shop-web`, tasks 410 to 418) as data, for UI tests and `owl dash --demo`. |

**Screens:**

1. Dashboard overview (120 columns)
2. Agent detail, diff tab
3. Approval prompt
4. Command palette
5. Narrow terminal (80 columns)
6. Visual system
7. Owlly's states
8. Start page
9. Work log page
10. Modules page
11. Journal page
12. Cost page
13. Settings page

Fonts: JetBrains Mono and Inter, both under the SIL Open Font License 1.1 (licence files in `html/fonts/`).

How to build the UI from these: `../docs/03-DESIGN-IMPLEMENTATION.md`.
