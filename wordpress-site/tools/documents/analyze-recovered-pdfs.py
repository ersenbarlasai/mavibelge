#!/usr/bin/env python3
"""
Kurtarılmış meslek PDF'lerinin SALT OKUNUR içerik incelemesi (PyMuPDF; ağ yok, PDF'e yazma yok).

    python -P tools/documents/analyze-recovered-pdfs.py <kurtarma-dizini> [--render 1|0] [--out <ad.json>]

Girdi: <kurtarma-dizini>/kurtarma-envanteri.json (recover-occupation-pdfs.js çıktısı).
Çıktı: <kurtarma-dizini>/<--out, varsayılan icerik-analizi.json> (VAR OLMAMALI; ezme yok) ve --render 1 ise
       <kurtarma-dizini>/ilk-sayfa/<sha256-ilk12>.png (ilk sayfa, 1.3x; yalnız görsel kontrol için).

Her dosya için: açılabilirlik, şifreleme bilgisi, sayfa sayısı, metin çıkarılabilirliği, belge başlığı,
form/talimat kontrol kodu (ör. F76/Rev.00/20.05.2019), "BELGELENDİRME PROGRAMININ ADI" satırındaki MYK kodu +
ad + seviye, metindeki bütün MYK kodları, gömülü dosya ve aktif içerik İŞARETLERİ (yalnız sözlük anahtarı
taraması; hiçbir şey çalıştırılmaz). Metin çıkarımı belirsizse alanlar null kalır ve 'uncertain' işaretlenir.
Bağımlılık: PyMuPDF (pymupdf). Yoksa çıkış 3.
"""
import hashlib
import json
import os
import re
import sys
import unicodedata

try:
    import pymupdf as fitz  # PyMuPDF >= 1.24
except Exception:  # pragma: no cover
    try:
        import fitz  # type: ignore
    except Exception:
        sys.stderr.write("EKSİK BAĞIMLILIK: PyMuPDF\n")
        sys.exit(3)

CODE_RE = re.compile(r"\b(\d{2}UY\d{4})\s*[-\u2010-\u2015]\s*(\d)(?:\s*/\s*(\d{2}))?")
CONTROL_RE = re.compile(r"\b([FT]\s?\d{1,3}(?:\.\d+)?)\s*/\s*Rev\.?\s*(\d{1,2})\s*/\s*(\d{2}\.\d{2}\.\d{4})", re.I)
LEVEL_RE = re.compile(r"\(?\s*Seviye\s*(\d)\s*\)?", re.I)
# Başka kuruluşa ait belge işaretleri (Mavi Belge logosu görseldir; metinde şirket unvanı ARANIR).
FOREIGN_ORG_RE = re.compile(r"\bMC\s+Belgelendirme|Ltd\.?\s*Şti|Eğitim Hizmetleri Ticaret", re.I)
ACTIVE_KEYS = ("/JavaScript", "/JS", "/OpenAction", "/Launch", "/AA", "/RichMedia", "/SubmitForm", "/EmbeddedFile")


def norm(s):
    return unicodedata.normalize("NFC", s or "")


def title_of(text):
    t = norm(text).upper()
    for cand in (
        "BELGELENDİRME PROGRAMI İNCELEME TALİMATI",
        "BELGELENDİRME PROGRAMI İNCELEME FORMU",
        "BELGELENDİRME PROGRAMI",
    ):
        if cand in t:
            return cand
    return None


def program_line(text):
    """'BELGELENDİRME PROGRAMININ ADI' başlığından sonraki ilk dolu satır."""
    lines = [l.strip() for l in norm(text).splitlines()]
    for i, l in enumerate(lines):
        if "PROGRAMININ ADI" in l.upper():
            for nxt in lines[i + 1 : i + 6]:
                if nxt:
                    return nxt
    return None


def active_flags(doc):
    found = set()
    try:
        n = doc.xref_length()
    except Exception:
        return ["xref_okunamadi"]
    for x in range(1, n):
        try:
            obj = doc.xref_object(x, compressed=False)
        except Exception:
            continue
        for k in ACTIVE_KEYS:
            if re.search(re.escape(k) + r"\b", obj):
                found.add(k)
    return sorted(found)


def analyze(path, render_dir):
    out = {"opened": False}
    try:
        doc = fitz.open(path)
    except Exception as e:
        out["error"] = "açılamadı: " + type(e).__name__
        return out
    out["opened"] = True
    meta = doc.metadata or {}
    out["encrypted_info"] = meta.get("encryption") or None
    out["needs_password"] = bool(doc.needs_pass)
    out["page_count"] = doc.page_count
    out["creation_date"] = meta.get("creationDate") or None
    out["mod_date"] = meta.get("modDate") or None
    out["producer"] = meta.get("producer") or None
    try:
        out["embedded_files"] = doc.embfile_count()
    except Exception:
        out["embedded_files"] = None
    out["active_content_markers"] = active_flags(doc)
    texts = []
    for i in range(doc.page_count):
        try:
            texts.append(doc[i].get_text())
        except Exception:
            texts.append("")
    full = norm("\n".join(texts))
    first = norm(texts[0] if texts else "")
    out["text_chars"] = len(full.strip())
    out["text_extractable"] = len(full.strip()) > 200
    out["document_title"] = title_of(first) or title_of(full)
    ctrl = CONTROL_RE.search(full)
    out["control_code"] = None if not ctrl else {
        "doc_no": re.sub(r"\s", "", ctrl.group(1)).upper(),
        "rev": ctrl.group(2),
        "date": ctrl.group(3),
        "raw": ctrl.group(0),
    }
    pl = program_line(full)
    out["program_line"] = pl
    code = CODE_RE.search(pl or "")
    lvl = LEVEL_RE.search(pl or "")
    out["program_code"] = None if not code else {
        "base": code.group(1),
        "level": code.group(2),
        "rev": code.group(3),
    }
    out["program_level_text"] = lvl.group(1) if lvl else None
    out["all_codes"] = sorted({m.group(1) + "-" + m.group(2) + ("/" + m.group(3) if m.group(3) else "") for m in CODE_RE.finditer(full)})
    out["foreign_org_markers"] = sorted({m.group(0) for m in FOREIGN_ORG_RE.finditer(full)})
    out["uncertain"] = (not out["text_extractable"]) or out["program_code"] is None or out["document_title"] is None
    if render_dir:
        try:
            pix = doc[0].get_pixmap(matrix=fitz.Matrix(1.3, 1.3))
            name = hashlib.sha256(open(path, "rb").read()).hexdigest()[:12] + ".png"
            target = os.path.join(render_dir, name)
            if not os.path.exists(target):
                pix.save(target)
            out["first_page_png"] = "ilk-sayfa/" + name
        except Exception as e:
            out["first_page_png"] = None
            out["render_error"] = type(e).__name__
    doc.close()
    return out


def main():
    if len(sys.argv) < 2:
        sys.stderr.write("kullanım: analyze-recovered-pdfs.py <kurtarma-dizini> [--render 1|0]\n")
        return 2
    root = sys.argv[1]
    render = "--render" in sys.argv and sys.argv[sys.argv.index("--render") + 1] == "1"
    inv = json.load(open(os.path.join(root, "kurtarma-envanteri.json"), encoding="utf-8"))
    out_name = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else "icerik-analizi.json"
    if not re.match(r"^[A-Za-z0-9._-]+\.json$", out_name):
        sys.stderr.write("HATA: geçersiz --out adı\n")
        return 2
    target = os.path.join(root, out_name)
    if os.path.exists(target):
        sys.stderr.write("HATA: " + out_name + " zaten var (ezme yok)\n")
        return 2
    render_dir = None
    if render:
        render_dir = os.path.join(root, "ilk-sayfa")
        os.makedirs(render_dir, exist_ok=True)
    results = []
    for f in inv["files"]:
        p = os.path.join(root, *f["recovered_file"].split("/"))
        h = hashlib.sha256(open(p, "rb").read()).hexdigest()
        r = analyze(p, render_dir)
        r["uploads_rel"] = f["uploads_rel"]
        r["sha256"] = h
        r["sha256_matches_inventory"] = h == f["sha256"]
        results.append(r)
    with open(target, "x", encoding="utf-8") as fh:
        json.dump({"tool": "wordpress-site/tools/documents/analyze-recovered-pdfs.py", "pymupdf": getattr(fitz, "VersionBind", None), "files": results}, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    ok = sum(1 for r in results if r.get("opened"))
    unc = sum(1 for r in results if r.get("uncertain"))
    sys.stdout.write("analiz: %d dosya, açılan %d, belirsiz %d, hash eşit %d\n" % (len(results), ok, unc, sum(1 for r in results if r["sha256_matches_inventory"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
