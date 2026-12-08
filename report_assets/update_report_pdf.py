"""Rewrite TopoAE_Project_Report.pdf text in place to match ABSTRACT.docx.

Each edited text block is redacted and re-flowed in the same box with the same
font family, size, colour and line height, so layout, logos and theme are kept.
Usage: python report_assets/update_report_pdf.py <in.pdf> <out.pdf>
"""
import html
import sys

import pymupdf

# Times New Roman from the OS matches the report's Times base-14 font.
FONTS = pymupdf.Archive("C:/Windows/Fonts")
FACE = ("@font-face{font-family:T;src:url(times.ttf);}"
        "@font-face{font-family:T;src:url(timesbd.ttf);font-weight:bold;}"
        "@font-face{font-family:T;src:url(timesi.ttf);font-style:italic;}"
        "@font-face{font-family:T;src:url(timesbi.ttf);font-weight:bold;font-style:italic;}"
        "@font-face{font-family:C;src:url(cour.ttf);}")

OLD_TITLE = ("TopoAE: A Topological Machine Learning Framework for Structural Damage "
             "Precursor Detection from Smartphone Acoustic Emission Signals")
NEW_TITLE = ("TopoAE: A Topological Machine Learning Framework for Bridge Health "
             "Monitoring and Damage Precursor Detection")

ABSTRACT = [
    "Effective bridge management requires spotting structural degradation early while estimating "
    "remaining load capacity and future condition trends. Although vibration monitoring is widely used "
    "to detect structural changes, conventional pipelines often depend on manually engineered spectral "
    "features. The <b>TopoAE</b> framework evaluates whether topological summaries extracted from "
    "delay-embedded vibration responses can serve as damage precursors, pairing signal-level anomaly "
    "analysis with fleet-scale condition modeling and single-bridge capacity estimation. Specifically, "
    "the investigation spans three components: a vibration classification and changepoint benchmark on "
    "a simulated beam, a condition-rating classifier trained on Pennsylvania National Bridge Inventory "
    "(NBI) records from 2011 to 2025 (26,828 bridges), and a load-rating and Markov deterioration study "
    "for an individual bridge.",
    "Because the Z24 benchmark dataset was unavailable, vibration experiments were conducted on a "
    "simulated Euler-Bernoulli beam across four damage states and ambient temperatures between "
    "&minus;5 and 35 &deg;C. A pipeline combining Takens delay embedding, persistent homology, and a "
    "Random Forest achieved a macro F1 score of 0.535, trailing conventional spectral features (0.907), "
    "a 1D CNN (0.919), and an LSTM (0.916), while a combined hybrid model reached 0.846. Topological "
    "features isolated severe damage reliably (F1 0.80) but failed to separate a 10% stiffness reduction "
    "from healthy thermal variation. Applying Bayesian online changepoint detection to the topological "
    "embeddings flagged a 25% stiffness loss in 5 of 30 test streams while triggering 5 false positives "
    "across 30 healthy temperature sweeps. On the Pennsylvania NBI fleet data, gradient boosting reached "
    "a macro F1 of 0.709 against 0.568 for an age-only baseline. For the 1975 case-study bridge (26.2 m "
    "span), the simplified capacity model produced a rating-factor interval that fell below official "
    "PennDOT ratings, alongside a separately labeled calibrated section case. A Markov deterioration "
    "chain projected over 50 years to reach Poor condition&mdash;an extrapolated, high-uncertainty "
    "estimate&mdash;and matched a naive persistence baseline in predictive accuracy.",
    "Overall, topological features did not surpass standard spectral or deep learning baselines on the "
    "simulated beam, whereas gradient boosting yielded clear gains over structure age alone for "
    "fleet-level NBI classification. Both the accompanying web interface and reproducible codebase are "
    "intended strictly as research software for methodological exploration. They do not demonstrate "
    "field readiness, Z24 benchmark validation, or suitability for operational structural engineering, "
    "all of which require physical sensor measurements and formal engineering inspection.",
]

RESULTS_512 = (
    "Across 343,511 real PA NBI rows (26,828 bridges), HistGradientBoosting reaches a macro F1 of 0.709 "
    "against 0.568 for the age-only baseline (accuracy 0.7169 vs. 0.5778), followed by Random Forest "
    "and Bagging DT. In Stage 4, a 4-state Markov chain is preferred over a 3-state chain on held-out "
    "log-likelihood (-316.94 vs -318.39), but its 2011&ndash;2025 backtest of bridge 42_000000000014901 "
    "only matches a naive persistence baseline in predictive accuracy (93.14% Fair, actual state Fair)."
)

CONCLUSION = (
    "Topological features extracted from delay-embedded vibration did not surpass standard spectral or "
    "deep learning baselines on the simulated Euler-Bernoulli beam (macro F1 0.535 vs. 0.907 spectral, "
    "0.919 1D CNN); they isolate severe damage (F1 0.80) but cannot separate a 10% stiffness loss from "
    "thermal variation, and a hybrid model reaches 0.846. Gradient boosting gives clear gains over "
    "structure age alone for Pennsylvania NBI fleet classification (0.709 vs. 0.568), while the "
    "single-bridge capacity and 50-year Markov projections remain extrapolated, high-uncertainty "
    "estimates. The web interface and codebase are research software only: they do not demonstrate "
    "field readiness, Z24 validation, or suitability for operational structural engineering."
)


INLINE_EDITS = [
    (10, "artifact bundle", "<b>bridge-pivot</b> branch", "<b>dev</b> branch"),
    (11, "release of TopoAE", "The <b>bridge-pivot</b> release of TopoAE", "TopoAE"),
    (12, "This chapter introduced", "TopoAE bridge-pivot system", "TopoAE system"),
    (17, "/api/v1/localization", "/api/v1/dashboard | /api/v1/localization | WebSocket", "/api/v1/dashboard | /api/v1/system"),
    (17, "Figure 3.2", " (bridge-pivot)", ""),
    (18, "All analytical stages", "displayed UI metrics.",
     "displayed UI metrics. A presenter route (/demo) adds a live in-browser beam lab and result slides for demonstrations."),
    (18, "Table 4.1", " (bridge-pivot)", ""),
    (20, "Table 4.2", " (bridge-pivot)", ""),
    (29, "This appendix provides", "<b>bridge-pivot</b> branch", "<b>dev</b> branch"),
]


def block_html(block):
    """Turn a text block back into HTML, keeping bold/italic runs."""
    out = []
    for line in block["lines"]:
        for s in line["spans"]:
            t = html.escape(s["text"])
            if "Bold" in s["font"]:
                t = f"<b>{t}</b>"
            if "Italic" in s["font"]:
                t = f"<i>{t}</i>"
            if "Courier" in s["font"]:
                t = f'<span style="font-family:C">{t}</span>'
            out.append(t)
        out.append(" ")
    return "".join(out).replace("  ", " ").strip()


def style_of(block, align):
    s = block["lines"][0]["spans"][0]
    n = len(block["lines"])
    lh = (block["lines"][-1]["bbox"][1] - block["lines"][0]["bbox"][1]) / (n - 1) if n > 1 else s["size"] * 1.39
    weight = "bold" if "Bold" in s["font"] else "normal"
    return (f"font-family:T;font-size:{s['size']:.2f}pt;color:#{s['color']:06x};"
            f"line-height:{lh:.2f}pt;text-align:{align};font-weight:{weight};margin:0;")


def rewrite(page, block, body_html, align="justify", bottom=None):
    r = pymupdf.Rect(block["bbox"])
    page.add_redact_annot(r)
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE,
                          graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    box = pymupdf.Rect(r.x0, r.y0 - 2, r.x1, bottom or r.y1 + 6)
    css = "p{" + style_of(block, align) + "}"
    spare = page.insert_htmlbox(box, f"<p>{body_html}</p>", css=FACE + css, archive=FONTS)
    assert spare[0] >= 0, f"text overflowed box on page {page.number + 1}"


def blocks(page):
    return [b for b in page.get_text("dict")["blocks"] if b["type"] == 0]


def main(src, dst):
    doc = pymupdf.open(src)

    # Cover: three centred title lines become one centred box.
    p = doc[0]
    tb = [b for b in blocks(p) if b["lines"][0]["spans"][0]["color"] == 0x2F5496]
    rect = pymupdf.Rect(tb[0]["bbox"]) | tb[-1]["bbox"]
    for b in tb:
        p.add_redact_annot(b["bbox"])
    p.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    merged = dict(tb[0], bbox=tuple(rect), lines=tb[0]["lines"] + tb[1]["lines"])
    css = "p{" + style_of(merged, "center") + "}"
    assert p.insert_htmlbox(pymupdf.Rect(rect.x0 - 15, rect.y0, rect.x1 + 15, rect.y1 + 8),
                            f"<p>{NEW_TITLE}</p>", css=FACE + css, archive=FONTS)[0] >= 0

    # Certificate, declaration, acknowledgements: swap the title inside the paragraph.
    for pn in (1, 2, 3):
        page = doc[pn]
        for b in blocks(page):
            h = block_html(b)
            if "Acoustic" in h:
                h = h.replace("</b> <b>", " ").replace("</b><b>", "")
                new = h.replace(html.escape(OLD_TITLE), html.escape(NEW_TITLE))
                assert new != h, f"title not found on page {pn + 1}"
                rewrite(page, b, new)

    # Abstract page: replace all body paragraphs with the new abstract.
    page = doc[4]
    body = [b for b in blocks(page) if abs(b["lines"][0]["spans"][0]["size"] - 10.8) < 0.05]
    first = body[0]
    rect = pymupdf.Rect(body[0]["bbox"]) | body[-1]["bbox"]
    for b in body:
        page.add_redact_annot(b["bbox"])
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    css = "p{" + style_of(first, "justify") + "margin-bottom:6.6pt;}"
    assert page.insert_htmlbox(pymupdf.Rect(rect.x0, rect.y0 - 2, rect.x1, 780),
                               "".join(f"<p>{t}</p>" for t in ABSTRACT), css=FACE + css, archive=FONTS)[0] >= 0

    # 5.1.2 results paragraph and 6.1 conclusion paragraph.
    for pn, starts, text in ((22, "Across 343,511", RESULTS_512), (26, "The ", CONCLUSION)):
        page = doc[pn]
        b = next(b for b in blocks(page)
                 if b["lines"][0]["spans"][0]["text"].startswith(starts)
                 and abs(b["lines"][0]["spans"][0]["size"] - 10.8) < 0.05)
        nxt = min((x["bbox"][1] for x in blocks(page) if x["bbox"][1] > b["bbox"][3]), default=780)
        rewrite(page, b, text, bottom=nxt - 2)

    # In-place wording fixes: (page index, text inside block, old, new).
    for pn, needle, old, new in INLINE_EDITS:
        page = doc[pn]
        b = next(b for b in blocks(page) if needle in block_html(b))
        h = block_html(b)
        assert old in h, f"{old!r} not on page {pn + 1}"
        below = [x["bbox"][1] for x in blocks(page) if x["bbox"][1] > b["bbox"][3]]
        align = "center" if b["bbox"][0] > 70 else "justify"
        rewrite(page, b, h.replace(old, new), align=align, bottom=(min(below) - 1) if below else None)

    doc.subset_fonts()  # embed only used glyphs of Times New Roman
    doc.save(dst, garbage=4, deflate=True)
    print("saved", dst)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
