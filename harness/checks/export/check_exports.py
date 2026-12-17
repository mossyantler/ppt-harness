"""Read-only checks against the active deck's rendered pages."""
import json
import posixpath
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from urllib.parse import unquote
from zipfile import ZipFile

try:
    import pymupdf as pdf
except ImportError:
    pdf = None

request = json.load(sys.stdin)
pages = request["pages"]
count = request["count"]
root = Path(request["outDir"]).resolve()
issues = []


def add(level, code, message, page=None):
    issue = dict(level=level, code=code, message=message)
    if page is not None:
        issue["page"] = page
    issues.append(issue)


def size_check(kind, filename, length):
    ok = length == count
    add("PASS" if ok else "ERROR", kind + ".count",
        f"{filename.name} · {length}장 (예상 {count}장)")


def normalize(text):
    return re.sub(r'\W+', '', unicodedata.normalize("NFKC", text).casefold())


def grams(text):
    return Counter(zip(text, text[1:]))


def compare(kind, n, text):
    if any(c in text for c in "\ufffd\x00"):
        add("WARNING", kind + ".glyph", f"{kind.upper()} 문자 깨짐 의심", n)
    if n > len(pages) or not pages[n-1].get("text"):
        return False
    expected = normalize(pages[n-1]["text"])
    if not expected:
        return False
    actual = normalize(text)
    # Preserve repeated terms but allow different DOM and drawing orders.
    if len(expected) < 4:
        ratio = float(expected in actual)
    else:
        ratio = (grams(expected) & grams(actual)).total() / (len(expected)-1)
    if ratio < 0.85:
        add("REVIEW", kind + ".content",
            f"{kind.upper()} 원문 연속 두 글자 일치율 {ratio:.0%} · 순서, 본문, 수식을 확인하세요.", n)
    return True


def pixels(pix):
    if pix.alpha:
        pix = pdf.Pixmap(pix, 0)
    if pix.colorspace.n != 3:
        pix = pdf.Pixmap(pdf.csRGB, pix)
    return pdf.Pixmap(pix, 320, 180).samples


def visual(n, pix, image, kind="pdf"):
    path = (root / image).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError("검증 폴더 내 기준 이미지가 없습니다.")
    ref = pdf.Pixmap(str(path))
    if abs(ref.width / ref.height - pix.width / pix.height) > 0.02:
        add("WARNING", kind+".aspect", kind.upper()+"와 기준 이미지의 종횡비가 다릅니다.", n)
    a, b = pixels(pix), pixels(ref)
    # Compare local tiles too, so a missing figure on a white page is visible.
    tiles = Counter()
    for i, (x, y) in enumerate(zip(a, b)):
        if abs(x-y) > 40:
            tiles[(i // 960 // 30, i % 960 // 120)] += 1
    if tiles.total() > len(a)*0.04 or max(tiles.values(), default=0) > 3600*0.30:
        add("REVIEW", kind+".visual", f"{kind.upper()} 화면 차이 {tiles.total()/len(a):.1%} · 그림 위치, 글꼴, 수식을 확인하세요.", n)


def check_pdf(path):
    if pdf is None:
        add("SKIPPED", "pdf.runtime", "PyMuPDF를 불러올 수 없습니다.")
        return
    with pdf.open(path) as doc:
        if not doc.is_pdf or doc.needs_pass:
            raise ValueError("PDF 형식 또는 암호를 확인하세요.")
        size_check("pdf", path, len(doc))
        extracted = compared = matched = 0
        for n, page in enumerate(doc, 1):
            text = page.get_text()
            pix = page.get_pixmap(matrix=pdf.Matrix(640/page.rect.width, 640/page.rect.width))
            if pix.is_unicolor:
                add("ERROR", "pdf.blank", "PDF 페이지가 단색입니다.", n)
            if text.strip():
                extracted += 1
                compared += compare("pdf", n, text)
            if n <= len(pages) and pages[n-1].get("image"):
                try:
                    visual(n, pix, pages[n-1]["image"])
                    matched += 1
                except Exception as exc:
                    add("SKIPPED", "pdf.reference", f"PDF 기준 화면 비교 실패 · {exc}", n)
        if extracted < len(doc):
            add("REVIEW", "pdf.raster", f"PDF {len(doc)-extracted}장에서 텍스트 추출 불가 · 글자와 수식을 육안으로 확인하세요.")
        if matched < count:
            add("SKIPPED", "pdf.images", f"PDF 기준 화면 비교 {matched}/{count}장")
        if compared < count and matched < count:
            add("SKIPPED", "pdf.text", f"PDF 원문 텍스트 비교 {compared}/{count}장")
        if doc.is_repaired:
            add("WARNING", "pdf.repair", "PDF를 열 때 내부 구조 복구가 필요했습니다.")


def relationships(z, part):
    folder, name = posixpath.split(part)
    rel = posixpath.join(folder, "_rels", name + ".rels")
    if rel not in z.namelist():
        return {}
    result = {}
    for entry in ET.fromstring(z.read(rel)):
        target = unquote(entry.attrib["Target"])
        resolved = posixpath.normpath(posixpath.join(folder, target)).lstrip("/")
        result[entry.attrib["Id"]] = (entry.attrib["Type"].split("/")[-1],
                                      None if entry.get("TargetMode") == "External" else resolved)
    return result


def rid(node):
    return next((v for k, v in node.attrib.items() if k.endswith("}id")), None)


def picture_bounds(tree, size, n):
    if size is None:
        return
    width, height = int(size.get("cx")), int(size.get("cy"))
    # Grouped children use a different coordinate system.
    for pic in tree.findall("./{*}cSld/{*}spTree/{*}pic"):
        transform = pic.find("./{*}spPr/{*}xfrm")
        if transform is None or transform.get("rot", "0") != "0":
            continue
        off, ext = transform.find("{*}off"), transform.find("{*}ext")
        if off is None or ext is None:
            continue
        x, y = int(off.get("x")), int(off.get("y"))
        w, h = int(ext.get("cx")), int(ext.get("cy"))
        if w <= 0 or h <= 0 or x >= width or y >= height or x+w <= 0 or y+h <= 0:
            add("ERROR", "pptx.bounds", "PPTX 그림이 화면에 보이지 않는 크기 또는 위치입니다.", n)
        elif min(x, y, width-x-w, height-y-h) < -12700:
            add("REVIEW", "pptx.crop", "PPTX 그림이 화면 밖으로 1pt 이상 벗어납니다.", n)


def check_pptx(path):
    with ZipFile(path) as z:
        bad = z.testzip()
        if bad:
            raise ValueError(f"CRC 오류 {bad}")
        part = "ppt/presentation.xml"
        presentation = ET.fromstring(z.read(part))
        rel = relationships(z, part)
        slides = presentation.findall("./{*}sldIdLst/{*}sldId")
        size_check("pptx", path, len(slides))
        seen = set()
        compared = notes = images = editable = 0
        fonts = set()
        for n, slide in enumerate(slides, 1):
            kind, target = rel.get(rid(slide), (None, None))
            if kind != "slide" or not target or target in seen or target not in z.namelist():
                add("ERROR", "pptx.order", "PPTX 슬라이드 연결 누락 또는 중복", n)
                continue
            seen.add(target)
            tree = ET.fromstring(z.read(target))
            picture_bounds(tree, presentation.find("./{*}sldSz"), n)
            links = relationships(z, target)
            runs = tree.findall(".//{*}txBody//{*}t")
            text = "".join(run.text or "" for run in runs)
            fonts.update(x.get("typeface") for x in tree.iter() if x.get("typeface"))
            if not text.strip():
                add("ERROR", "pptx.editable", "PPTX 편집 가능한 텍스트가 없습니다.", n)
            else:
                editable += 1
            compared += compare("pptx", n, text)
            for blip in tree.findall(".//{*}blip"):
                keys = [v for k, v in blip.attrib.items() if k.endswith(("}embed", "}link"))]
                if not keys:
                    add("ERROR", "pptx.image", "PPTX 그림 참조가 없습니다.", n)
                for key in keys:
                    typ, media = links.get(key, (None, None))
                    if typ == "image" and media is None:
                        add("REVIEW", "pptx.external", "PPTX 외부 연결 그림은 확인하지 않았습니다.", n)
                    elif typ != "image" or media not in z.namelist() or not z.getinfo(media).file_size:
                        add("ERROR", "pptx.image", f"PPTX 그림 누락 · {key}", n)
                    else:
                        images += 1
            for typ, note in links.values():
                if typ == "notesSlide":
                    if note not in z.namelist():
                        add("ERROR", "pptx.notes", "PPTX 발표자 노트 연결이 끊겼습니다.", n)
                    else:
                        body = ET.fromstring(z.read(note))
                        notes += int(any(sp.find(".//{*}ph[@type='body']") is not None and
                                         "".join(sp.itertext()).strip() for sp in body.findall(".//{*}sp")))
        if compared < count:
            add("SKIPPED", "pptx.text", f"PPTX 원문 텍스트 비교 {compared}/{count}장")
        add("REVIEW", "pptx.objects", f"PPTX 편집 가능한 글자 {editable}장, 그림 참조 {images}개, 노트 본문 {notes}장, "
            f"명시된 글꼴 {', '.join(sorted(fonts)) or '없음'} · 본문 편집 범위와 노트 내용을 확인하세요.")
        if request.get("pptScreens") and pdf and len(slides)==count:
            for i, page in enumerate(pages,1):
                visual(i, pdf.Pixmap(str(root/"powerpoint"/f"{i}.png")), page["image"], "pptx")
            add("PASS", "pptx.render", f"PowerPoint {count}장 렌더링 완료")
        else:
            add("SKIPPED", "pptx.visual", "PowerPoint 화면 렌더링 미실행 · 그림 위치, 대체 글꼴 및 수식은 육안 확인이 필요합니다.")


for kind, filename in request["files"].items():
    try:
        (check_pdf if kind == "pdf" else check_pptx)(Path(filename))
    except Exception as exc:
        add("ERROR", kind + ".read", f"{Path(filename).name} 검사 실패 · {exc}")
print(json.dumps(issues, ensure_ascii=False))
