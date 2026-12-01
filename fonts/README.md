# Browser fonts

The page serves these files locally. All sources below were fetched on 2026-12-01 from [google/fonts at commit 3be84ecb1cb6f259e6766badc72d86fcb28f5232](https://github.com/google/fonts/tree/3be84ecb1cb6f259e6766badc72d86fcb28f5232). Each family's licence says: "This Font Software is licensed under the SIL Open Font License, Version 1.1."

| Local file | Source at that commit | Weights | Licence text |
|---|---|---|---|
| `ArchivoBlack-Regular.woff2` | [ArchivoBlack-Regular.ttf](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/archivoblack/ArchivoBlack-Regular.ttf) | 400 | [OFL-ArchivoBlack.txt](../LICENSES/OFL-ArchivoBlack.txt) |
| `IBMPlexMono-Regular.woff2` | [IBMPlexMono-Regular.ttf](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/ibmplexmono/IBMPlexMono-Regular.ttf) | 400 | [OFL-IBMPlexMono.txt](../LICENSES/OFL-IBMPlexMono.txt) |
| `IBMPlexMono-SemiBold.woff2` | [IBMPlexMono-SemiBold.ttf](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/ibmplexmono/IBMPlexMono-SemiBold.ttf) | 600 | [OFL-IBMPlexMono.txt](../LICENSES/OFL-IBMPlexMono.txt) |
| `IBMPlexSans-Variable.woff2` | [IBMPlexSans[wdth,wght].ttf](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/ibmplexsans/IBMPlexSans%5Bwdth%2Cwght%5D.ttf) | 400, 500, 600 | [OFL-IBMPlexSans.txt](../LICENSES/OFL-IBMPlexSans.txt) |

The licence files are unchanged copies of `OFL.txt` beside each source. Their source URLs are [Archivo Black](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/archivoblack/OFL.txt), [IBM Plex Mono](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/ibmplexmono/OFL.txt) and [IBM Plex Sans](https://github.com/google/fonts/blob/3be84ecb1cb6f259e6766badc72d86fcb28f5232/ofl/ibmplexsans/OFL.txt).

## Conversion

The fonts' own ready-made WOFF2 releases used different versions from the original page's Google Fonts response. A browser comparison showed a 10 pixel change in page height. To keep the page's appearance, these files were converted from the matching Google Fonts TTF sources: Archivo Black 1.006, IBM Plex Mono 2.3 and IBM Plex Sans 3.201. This changes the container format, not the glyphs or metrics. No build or download is needed to use the page.

The conversion used the installed FontTools 4.63.0 with WOFF2 support. With each downloaded TTF in a temporary directory, the conversion is:

```python
from fontTools.ttLib import TTFont

font = TTFont(source_ttf, recalcTimestamp=False)
font.flavor = "woff2"
font.save(destination_woff2)
```

The files retain all upstream glyphs. The CSS uses Google's original Latin Unicode range. The prose is Latin; the pound sign, middle dot and multiplication sign are in that range. Arrow symbols keep the same font fallback as before. The variable Sans file serves all three requested weights.

| Source TTF | SHA-256 |
|---|---|
| `ArchivoBlack-Regular.ttf` | `dd9a89a019b4849f66ab75455fe7bdf931311042cbb0f0f97acc061539703180` |
| `IBMPlexMono-Regular.ttf` | `6a3412f058c7d8dfd9170c41e85ade48e5156ecb89356110ca57a0a27734af46` |
| `IBMPlexMono-SemiBold.ttf` | `d3c38e55c78f5b0f28009fddba4834ec503278936a5986032424c9bd2d23aa46` |
| `IBMPlexSans[wdth,wght].ttf` | `3b031aa4216174205bd8471f88a49b91f093169e9e87bd5262242bc5967fe2e3` |

Font vendoring, the console digest and their checks were prepared with GPT-6 in Codex.
