#!/usr/bin/env python3
"""Compares the text the original and Blood take from made-up documents.
python3 harness/documents.py ORIGINAL_BIN_MJS [NAME]   (SHOW=1 prints both texts)"""
import io, json, os, subprocess, sys, tempfile, zipfile
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
O = ' '.join(f'xmlns:{k}="urn:oasis:names:tc:opendocument:xmlns:{v}:1.0"' for k, v in dict(office='office', text='text', table='table', draw='drawing', style='style', presentation='presentation', svg='svg-compatible', fo='xsl-fo-compatible').items())
S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
def rels(*l): return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ''.join(f'<Relationship Id="{i}" Type="{R}/{t}" Target="{g}"/>' for i, t, g in l) + '</Relationships>'
def archive(parts, method=zipfile.ZIP_DEFLATED):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', method) as z:
        for k, v in parts.items(): z.writestr(k, v)
    return b.getvalue()
def p(t, style='', pre=''): return f'<w:p>{f"<w:pPr><w:pStyle w:val=%s/></w:pPr>" % chr(34) .join(["", style, ""]) if style else ""}{pre}{t}</w:p>'
def r(t, props=''): return f'<w:r>{f"<w:rPr>{props}</w:rPr>" if props else ""}<w:t xml:space="preserve">{t}</w:t></w:r>'
def docx(body, **more): return archive({'word/document.xml': f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document {W}><w:body>{body}<w:sectPr/></w:body></w:document>', **{k.replace('__', '/').replace('_x', '.xml'): v for k, v in more.items()}})
def tc(t, props=''): return f'<w:tc><w:tcPr>{props}</w:tcPr>{t}</w:tc>'
def tr(*c): return '<w:tr>' + ''.join(c) + '</w:tr>'
def fld(kind): return f'<w:r><w:fldChar w:fldCharType="{kind}"/></w:r>'
def pic(descr, name='wp:inline', after=''): return f'<w:r><w:drawing><{name}><wp:docPr id="1" name="x" descr="{descr}"/><a:graphic><a:graphicData><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="i.png"/></pic:nvPicPr></pic:pic>{after}</a:graphicData></a:graphic></{name}></w:drawing></w:r>'
styles = f'<w:styles {W}><w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="heading 2"/></w:style><w:style w:type="paragraph" w:styleId="Deep"><w:name w:val="Deep"/><w:basedOn w:val="Outlined"/></w:style><w:style w:type="paragraph" w:styleId="Outlined"><w:name w:val="Outlined"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style><w:style w:type="character" w:styleId="Up"><w:name w:val="Up"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style><w:style w:type="character" w:styleId="Secret"><w:name w:val="Secret"/><w:rPr><w:vanish/></w:rPr></w:style></w:styles>'
notes = f'<w:footnotes {W}><w:footnote w:id="0" w:type="separator"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="2">{p(r(" A note"))}{p(r("in two parts "))}</w:footnote></w:footnotes>'
wordrels = rels(('a', 'styles', 'styles.xml'), ('b', 'footnotes', 'footnotes.xml'))
def pptx(slides, notes=None):
    parts = {'ppt/presentation.xml': f'<p:presentation {P}><p:sldMasterIdLst/><p:sldIdLst>' + ''.join(f'<p:sldId id="{256+i}" r:id="r{i}"/>' for i in range(len(slides))) + '</p:sldIdLst></p:presentation>', 'ppt/_rels/presentation.xml.rels': rels(*[(f'r{i}', 'slide', f'slides/slide{i+1}.xml') for i in range(len(slides))])}
    for i, s in enumerate(slides): parts[f'ppt/slides/slide{i+1}.xml'] = f'<p:sld {P}><p:cSld><p:spTree>{s}</p:spTree></p:cSld></p:sld>'
    if notes: parts['ppt/slides/_rels/slide1.xml.rels'] = rels(('n', 'notesSlide', '../notesSlides/n1.xml')); parts['ppt/notesSlides/n1.xml'] = f'<p:notes {P}><p:cSld><p:spTree>{notes}</p:spTree></p:cSld></p:notes>'
    return archive(parts)
def ap(t): return f'<a:p>{t}</a:p>'
def ar(t, attrs='', inner=''): return f'<a:r><a:rPr {attrs}>{inner}</a:rPr><a:t>{t}</a:t></a:r>'
def sp(t, ph='', attrs=''): return f'<p:sp><p:nvSpPr><p:cNvPr id="1" name="s" {attrs}/><p:cNvSpPr/><p:nvPr>{f"<p:ph type=%s/>" % (chr(34)+ph+chr(34)) if ph else ""}</p:nvPr></p:nvSpPr><p:txBody>{t}</p:txBody></p:sp>'
def xlsx(sheets, shared='', sty=''):
    parts = {'xl/workbook.xml': f'<workbook {S}><sheets>' + ''.join(f'<sheet name="{n}" sheetId="{i+1}" r:id="s{i}"/>' for i, (n, _) in enumerate(sheets)) + '</sheets></workbook>', 'xl/_rels/workbook.xml.rels': rels(*[(f's{i}', 'worksheet', f'worksheets/sheet{i+1}.xml') for i in range(len(sheets))], ('ss', 'sharedStrings', '/xl/sharedStrings.xml'), ('st', 'styles', 'styles.xml'))}
    for i, (_, s) in enumerate(sheets): parts[f'xl/worksheets/sheet{i+1}.xml'] = f'<worksheet {S}>{s}</worksheet>'
    if shared: parts['xl/sharedStrings.xml'] = f'<sst {S}>{shared}</sst>'
    if sty: parts['xl/styles.xml'] = f'<styleSheet {S}>{sty}</styleSheet>'
    return archive(parts)
def odf(body, auto='', styles=''): return archive({'mimetype': 'x', 'content.xml': f'<office:document-content {O} xmlns:xlink="x" xmlns:drawooo="http://openoffice.org/2010/draw"><office:automatic-styles>{auto}</office:automatic-styles><office:body>{body}</office:body></office:document-content>', **({'styles.xml': f'<office:document-styles {O}><office:styles>{styles}</office:styles></office:document-styles>'} if styles else {})})
def epub(chapters, items='', **more):
    spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
    man = ''.join(f'<item id="c{i}" href="text/c%20{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(chapters)))
    return archive({'META-INF/container.xml': '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', 'OEBPS/book.opf': f'<package xmlns="http://www.idpf.org/2007/opf"><manifest>{man}{items}</manifest><spine>{spine}</spine></package>', **{f'OEBPS/text/c {i}.xhtml': f'<?xml version="1.0"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "x"><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>T</title></head><body>{c}</body></html>' for i, c in enumerate(chapters)}})
def nb(*cells): return json.dumps({'cells': list(cells), 'nbformat': 4}).encode()
def code(src, *outs): return {'cell_type': 'code', 'source': src, 'outputs': list(outs)}
def rtf(body, head=r'\ansi\ansicpg1252\deff0{\fonttbl{\f0\fnil\fcharset0 Arial;}{\f1\fnil\fcharset204 Cyr;}{\f2\fnil\fcharset2 Symbol;}}'): return ('{\\rtf1' + head + body + '}').encode('latin1')

docs = {
 'plain.docx': docx(p(r('Hello ') + r('world &amp; more')) + p(r('Second')) + p('') + p(r('After a blank'))),
 'heads.docx': docx(p(r('Title'), 'Heading1') + p(r('Sub'), 'berschrift2') + p(r('Deep'), 'Deep') + p('', 'Heading3') + p(r('Body'), 'Normal'), word__styles_x=styles, **{'word/_rels/document.xml.rels': wordrels}),
 'direct.docx': docx('<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>' + r('Direct') + '</w:p>'),
 'table.docx': docx(p(r('Before')) + '<w:tbl>' + tr(tc(p(r('A'))), tc(p(r('B')) + p(r('two')))) + tr(tc(p(r('wide')), '<w:gridSpan w:val="2"/>'), tc(p(r('C')))) + tr(tc(p('')), tc(p(r('only second')))) + tr(tc(p(''))) + '</w:tbl>' + p(r('After'))),
 'merge.docx': docx('<w:tbl>' + tr(tc(p(r('top')), '<w:vMerge w:val="restart"/>'), tc(p(r('x')))) + tr(tc(p(r('hid')), '<w:vMerge/>'), tc(p(r('y')))) + '</w:tbl>'),
 'nested.docx': docx('<w:tbl>' + tr(tc(p(r('out')) + '<w:tbl>' + tr(tc(p(r('in1'))), tc(p(r('in2')))) + '</w:tbl>' + p('')), tc(p(r('next')))) + '</w:tbl>'),
 'notes.docx': docx(p(r('Text') + '<w:r><w:footnoteReference w:id="2"/></w:r>' + r(' goes on.')), word__footnotes_x=notes, word__styles_x=styles, **{'word/_rels/document.xml.rels': wordrels}),
 'fields.docx': docx(p(r('See ') + fld('begin') + '<w:r><w:instrText> PAGEREF x </w:instrText></w:r>' + fld('separate') + r('12') + fld('end') + r('.') + fld('begin') + r('code') + fld('end') + r('!'))),
 'marks.docx': docx(p(r('10') + r('-3', '<w:vertAlign w:val="superscript"/>') + r(' H') + r('2', '<w:vertAlign w:val="subscript"/>') + r('O ') + r('th', '<w:vertAlign w:val="superscript"/>') + r('4', '<w:rStyle w:val="Up"/>') + r('secret', '<w:vanish/>') + r('styled', '<w:rStyle w:val="Secret"/>') + r('shown', '<w:vanish w:val="0"/>') + '<w:r><w:tab/><w:t>tab</w:t><w:br/><w:t>line</w:t><w:noBreakHyphen/><w:t>x</w:t><w:sym w:font="Symbol" w:char="F061"/></w:r>') + p('<w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins>' + r('new') + '</w:ins>'), word__styles_x=styles, **{'word/_rels/document.xml.rels': wordrels}),
 'pictures.docx': docx(p(r('A') + pic('A red car') + r('B')) + p(pic('photo.png')) + p(pic('Chart of sales')) + p(r('Chart of sales'), 'Caption') + p(r('Ends.') + pic('Then this'))),
 'boxes.docx': docx(p('<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:docPr id="1" name="b"/><w:txbxContent>' + p(r('In a box')) + p(r('two')) + '</w:txbxContent></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>' + p(r('In a box')) + '</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent>' + r('anchor'))),
 'sdt.docx': docx('<w:sdt><w:sdtContent>' + p(r('control')) + '</w:sdtContent></w:sdt>' + p('<w:hyperlink>' + r('link') + '</w:hyperlink>')),
 'moved.docx': archive({'_rels/.rels': rels(('x', 'officeDocument', '/word/document2.xml')), 'word/document2.xml': f'<w:document {W}><w:body>{p(r("second name"))}</w:body></w:document>'}),
 'stored.docx': archive({'word/document.xml': f'<w:document {W}><w:body>{p(r("kept plain"))}</w:body></w:document>'}, zipfile.ZIP_STORED),
 'utf16.docx': archive({'word/document.xml': f'<?xml version="1.0" encoding="UTF-16"?><w:document {W}><w:body>{p(r("wide é"))}</w:body></w:document>'.encode('utf-16')}),
 'broken.docx': archive({'word/document.xml': f'<w:document {W}><w:body><w:p>'}),
 'nothing.docx': docx(''), 'junk.docx': b'this is no archive', 'empty.docx': b'',
 'bomb.docx': archive({'word/document.xml': f'<w:document {W}><w:body>{p(r("a" * 3000000))}</w:body></w:document>'}),
 'long.docx': docx(''.join(p(r(f'Paragraph {i} is number {i * 7919 % 10007}')) for i in range(40000))),
 'nodes.docx': docx(''.join(p(r(f'{i * 7919 % 10007}')) for i in range(90000))),
 'slides.pptx': pptx([sp(ap(ar('Title')), 'title') + sp(ap(ar('one') + '<a:br/>' + ar('two')) + ap(ar('m') + ar('2', 'baseline="30000"') + ar('x', 'baseline="-25000"'))), sp(ap(ar('Slide ') + '<a:fld type="slidenum"><a:t>&lt;number&gt;</a:t></a:fld>')) + sp(ap(ar('hidden')), attrs='hidden="1"'), ''], sp(ap(ar('Say this')), 'body') + sp(ap(ar('7')), 'sldNum')),
 'grid.pptx': pptx(['<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc gridSpan="2"><a:txBody>' + ap(ar('wide')) + '</a:txBody></a:tc><a:tc hMerge="1"><a:txBody>' + ap('') + '</a:txBody></a:tc><a:tc><a:txBody>' + ap(ar('c')) + '</a:txBody></a:tc></a:tr><a:tr><a:tc><a:txBody>' + ap(ar('d')) + ap(ar('e')) + '</a:txBody></a:tc><a:tc><a:txBody>' + ap(ar('f')) + '</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>', '<p:pic><p:nvPicPr><p:cNvPr id="3" name="x" descr="A dog"/></p:nvPicPr></p:pic><p:pic><p:nvPicPr><p:cNvPr id="3" name="x" descr="dog.jpg"/></p:nvPicPr></p:pic>']),
 'book.xlsx': xlsx([('First', '<cols><col min="3" max="3" style="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>1.5</v></c><c r="C2"><v>45000</v></c><c r="D2" s="2"><v>0.25</v></c></row><row r="4"><c r="B4" t="b"><v>1</v></c><c r="C4" t="e"><v>#N/A</v></c><c r="D4" t="str"><f>A1&amp;"x"</f><v>calc</v></c><c r="E4"><f>SUM(A1:A2)</f></c><c r="F4" t="inlineStr"><is><t>in line</t></is></c></row><row r="5"><c r="A5" t="s"><v>2</v></c></row></sheetData>'), ('Two &amp; x_x0041_', '<sheetData><row><c><v>1</v></c><c><v>2</v></c></row></sheetData>'), ('Empty', '<sheetData/>')], '<si><t>Name</t></si><si><r><t>Ri</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>2</t></r><rPh sb="0" eb="1"><t>ph</t></rPh></si><si><t xml:space="preserve"> a\nb_x000D_ </t></si>', '<numFmts><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="General"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/></cellXfs>'),
 'far.xlsx': xlsx([('S', '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="ZZ1"><v>9</v></c></row></sheetData>')]),
 'text.odt': odf('<office:text><text:h text:outline-level="2">Head  ing</text:h><text:p>One<text:s text:c="3"/>two<text:tab/>three<text:line-break/>four  </text:p><text:p>Note<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>The note</text:p><text:p>more</text:p></text:note-body></text:note> after</text:p><text:list><text:list-item><text:p>item a</text:p></text:list-item><text:list-item><text:p>item b</text:p></text:list-item></text:list><text:p>x<text:span text:style-name="T1">2</text:span> <text:span text:style-name="T2">unseen</text:span><office:annotation><text:p>comment</text:p></office:annotation></text:p></office:text>', '<style:style style:name="T1" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style><style:style style:name="T2" style:family="text" style:parent-style-name="Hid"/>', '<style:style style:name="Hid" style:family="text"><style:text-properties text:display="none"/></style:style>'),
 'table.odt': odf('<office:text><text:p>Before</text:p><table:table table:name="T"><table:table-column/><table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>a</text:p><text:p>b</text:p></table:table-cell><table:covered-table-cell/><table:table-cell><text:p>c</text:p></table:table-cell></table:table-row></table:table><text:p>After</text:p></office:text>'),
 'pictures.odt': odf('<office:text><text:p>A<draw:frame text:anchor-type="as-char"><draw:image/><svg:title>Pic</svg:title><svg:desc>of a cat</svg:desc></draw:frame>b</text:p><text:p>c<draw:frame text:anchor-type="paragraph"><draw:text-box><text:p>boxed</text:p><text:p>text</text:p></draw:text-box></draw:frame>d</text:p></office:text>'),
 'sheet.ods': odf('<office:spreadsheet><table:table table:name="Data"><table:table-row><table:table-cell office:value-type="string"><text:p>Name</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2" office:value-type="float" office:value="3"><text:p>3</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000"/></table:table-row><table:table-row table:number-rows-repeated="2"><table:table-cell/><table:table-cell office:value-type="percentage" office:value="0.5"/><table:table-cell office:value-type="currency" office:value="4" office:currency="EUR"/></table:table-row><table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="1000"/></table:table-row></table:table><table:table/></office:spreadsheet>'),
 'show.odp': odf('<office:presentation><draw:page draw:name="page1"><draw:frame><draw:text-box><text:p>Hello <text:page-number>&lt;number&gt;</text:page-number></text:p></draw:text-box></draw:frame><presentation:notes><draw:page-thumbnail/><draw:frame presentation:class="notes"><draw:text-box><text:p>speak</text:p></draw:text-box></draw:frame><draw:frame presentation:class="page-number"><draw:text-box><text:p>9</text:p></draw:text-box></draw:frame></presentation:notes></draw:page><draw:page draw:name="End"><draw:frame><draw:text-box><text:p><text:page-name>&lt;slide-name&gt;</text:page-name></text:p></draw:text-box></draw:frame></draw:page></office:presentation>'),
 'book.epub': epub(['<h1>One</h1><p>First &nbsp;&mdash; <b>bold</b><br/>next</p>\n<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul><hr/><blockquote><p>quoted</p></blockquote>', '<p>x<sup>2</sup> H<sub>2</sub>O<a epub:type="noteref" href="#n">3</a></p><pre>code\n  in\n\n\n\nlines</pre><p>after</p><p hidden="">no</p><div style="display: none !important">never</div><p>See <img src="a.png" alt="a tree"/>here. <input type="checkbox" checked=""/>done</p>\n\n\n\n<section><p>s</p></section>']),
 'table.epub': epub(['<table><caption>Cap</caption><thead><tr><th>A</th><th colspan="2">B</th><th>C</th></tr></thead><tfoot><tr><td>foot</td></tr></tfoot><tbody><tr><td rowspan="2">tall</td><td>1</td></tr><tr><td>2</td><td><p>3</p><p>4</p></td></tr></tbody></table><p>end</p>']),
 'missing.epub': epub(['<p>fine</p>'], '').replace(b'nothing', b'nothing'),
 'bad.epub': epub(['<p>ok</p>', '<p>&bogus; x</p>', '<ruby>漢<rt>kan</rt></ruby><p>„Zitat“ <img alt="glyph" src="x"/>.</p>']),
 'plain.rtf': rtf(r'Hello \b bold\b0  text\par Second line\line soft\tab tab\par \'e9\u233?\u8364\'80 \{braces\} \emdash  \ldblquote q\rdblquote\~x\_y\par'),
 'fonts.rtf': rtf(r'{\f1 \'cf\'f0\'e8\'e2\'e5\'f2} {\f2 \u61537?} caf\'e9\par{\*\generator hidden}{\info{\title T}}{\pict 0102}visible\par'),
 'table.rtf': rtf(r'before\par\trowd\cellx1000\cellx2000\intbl a\cell b\par c\cell\row\pard after\par'),
 'marks.rtf': rtf(r'x{\super 2} y{\super th} H{\sub 2}O {\v hidden}{\deleted gone}shown{\footnote\pard\plain{\super\chftn} A note }. end\par {\field{\*\fldinst HYPERLINK "u"}{\fldrslt link}}\par'),
 'emoji.rtf': rtf(r'\uc1 \u55357?\u56832? done\par'),
 'dos.rtf': rtf(r"\'82\'e1\par", r'\pc'), 'cyr.rtf': rtf(r"\'cf\'f0\par", r'\ansi\ansicpg1251'), 'bad.rtf': rtf(r"x", r'\ansicpg999'), 'not.rtf': b'hello', 'big.rtf': rtf('word ' * 300000),
 'cells.ipynb': nb({'cell_type': 'markdown', 'source': ['# Title\n', 'text']}, code('print(1)\n', {'output_type': 'stream', 'name': 'stdout', 'text': ['a\n']}, {'output_type': 'stream', 'name': 'stdout', 'text': 'b'}, {'output_type': 'execute_result', 'data': {'text/plain': ['3']}}), code('', {'output_type': 'stream', 'name': 'stderr', 'text': '\n '}), {'cell_type': 'raw', 'source': 'r\n\n\n\n'}, {'cell_type': 'odd', 'source': 'x'}, 5),
 'errors.ipynb': nb(code('boom()', {'output_type': 'error', 'ename': 'ValueError', 'evalue': 'bad', 'traceback': ['\x1b[0;31mTrace\x1b[0m', 'line 2']}), code('p', {'output_type': 'stream', 'name': 'stdout', 'text': ' 10%\r 50%\r100%\ndone\x1b[1mB\x1b[0m\r\n'}), code('m', {'output_type': 'display_data', 'data': {'text/plain': '<IPython.core.display.Markdown object>', 'text/markdown': '**x**'}}, {'output_type': 'display_data', 'data': {'application/json': {'b': 1, 'a': [1, 2.5]}}}, {'output_type': 'display_data', 'data': {'image/png': 'AAAA'}})),
 'none.ipynb': b'{"cells":[]}', 'bad.ipynb': b'{"cells":', 'odd.ipynb': b'{"nope":1}',
}
def ask(cmd, path):
    o = subprocess.run([*cmd, '__document-text', path, os.path.splitext(path)[1]], capture_output=True, timeout=60, stdin=subprocess.DEVNULL, env={**os.environ, 'T3CODE_HOME': '/nonexistent'})
    return o.returncode, o.stdout.decode('utf8', 'replace')
same = 0; diff = []
with tempfile.TemporaryDirectory(prefix='t3b-documents-') as d:
    for name, data in docs.items():
        if len(sys.argv) > 2 and sys.argv[2] not in name: continue
        path = os.path.join(d, name); open(path, 'wb').write(data)
        a, b = ask(['node', sys.argv[1]], path), ask(['build/t3b'], path)
        if a == b: same += 1
        else:
            diff.append(name); i = next((i for i, (x, y) in enumerate(zip(a[1], b[1])) if x != y), min(len(a[1]), len(b[1])))
            print(f'{name}: exit {a[0]} {b[0]}, length {len(a[1])} {len(b[1])}, at {i}:\n   original {a[1][max(0,i-30):i+60]!r}\n   blood    {b[1][max(0,i-30):i+60]!r}')
        if os.environ.get('SHOW'): print('==', name, a[0], '\n' + a[1][:1500])
print(f'{same} same, {len(diff)} different', *diff)
