/**
 * An `.xlsx` shaped like Excel writes it (#571): a theme, shared strings with
 * a rich-text run, shared and array formulas, `_xlfn.` prefixes, built-in and
 * custom number formats, theme and indexed colours, borders stored on both
 * sides of an edge, a `<col>` running to XFD, a frozen pane, merges, defined
 * names (workbook, sheet and print area), a hidden row, plus features that
 * are reported as dropped (conditional formatting, data validation,
 * hyperlinks, a drawing, a hidden sheet, a pattern fill).
 */
import { writeZip } from '../../src/export/zip-writer';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';

const theme = `${decl}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements><a:clrScheme name="Office">
<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
<a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>
<a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme></a:themeElements></a:theme>`;

// cellXfs: 0 default, 1 bold + theme fill (accent1, tint 0.8) + bottom border, 2 date (built-in 14),
// 3 custom currency, 4 percent (built-in 9) right-aligned + wrap, 5 indexed red text + left border, 6 pattern fill.
const styles = `${decl}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts>
<fonts count="3"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><i/><u/><sz val="11"/><color indexed="10"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor theme="4" tint="0.79998168889431442"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="lightGrid"><fgColor rgb="FFFF0000"/></patternFill></fill></fills>
<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color indexed="64"/></bottom><diagonal/></border>
<border><left style="double"><color rgb="FF1F4E79"/></left><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const shared = `${decl}<sst xmlns="${MAIN}" count="8" uniqueCount="7"><si><t>Region</t></si><si><t>Sales</t></si><si><t>North</t></si><si><t>South</t></si>
<si><r><rPr><b/></rPr><t>Mixed</t></r><r><t xml:space="preserve"> runs</t></r></si><si><t>007</t></si><si><t>=not a formula</t></si></sst>`;

const sheet1 = `${decl}<worksheet xmlns="${MAIN}" xmlns:r="${R}"><dimension ref="A1:E6"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="14.7109375" customWidth="1"/><col min="6" max="16384" width="9.140625" style="0"/></cols>
<sheetData>
<row r="1" spans="1:5"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="1" t="s"><v>1</v></c><c r="C1" s="1"/></row>
<row r="2" spans="1:5"><c r="A2" t="s"><v>2</v></c><c r="B2" s="3"><v>1200.5</v></c><c r="C2"><f t="shared" ref="C2:C3" si="0">B2*2</f><v>2401</v></c><c r="D2" s="2"><v>46085</v></c></row>
<row r="3" spans="1:5"><c r="A3" t="s"><v>3</v></c><c r="B3" s="3"><v>800</v></c><c r="C3"><f t="shared" si="0"/><v>1600</v></c><c r="D3" s="4"><v>0.25</v></c></row>
<row r="4" spans="1:5" ht="30" customHeight="1"><c r="A4" t="s"><v>4</v></c><c r="B4"><f>SUM(B2:B3)</f><v>2000.5</v></c><c r="C4"><f>_xlfn.XLOOKUP("South",A2:A3,B2:B3)</f><v>800</v></c><c r="D4" t="b"><v>1</v></c></row>
<row r="5" spans="1:5" hidden="1"><c r="A5" t="s"><v>5</v></c><c r="B5" t="s"><v>6</v></c><c r="C5" t="inlineStr"><is><t>inline</t></is></c><c r="D5" t="e"><v>#N/A</v></c><c r="E5" s="5" t="str"><f>A2&amp;"!"</f><v>North!</v></c></row>
<row r="6" spans="1:5"><c r="A6"><f t="array" ref="A6:B6">TRANSPOSE(B2:B3)</f><v>1200.5</v></c><c r="B6"><v>800</v></c><c r="C6" s="6"><f>NOSUCHFUNC(1)</f><v>3</v></c></row>
</sheetData>
<mergeCells count="1"><mergeCell ref="D6:E6"/></mergeCells>
<conditionalFormatting sqref="B2:B3"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1000</formula></cfRule></conditionalFormatting>
<dataValidations count="1"><dataValidation type="list" sqref="A2:A3"><formula1>"North,South"</formula1></dataValidation></dataValidations>
<hyperlinks><hyperlink ref="A1" r:id="rId9"/></hyperlinks>
<drawing r:id="rId2"/></worksheet>`;

const sheet2 = `${decl}<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><f>Data!B4*Rate</f><v>200.05</v></c></row></sheetData></worksheet>`;
const sheet3 = `${decl}<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>secret</t></is></c></row></sheetData></worksheet>`;

const workbook = `${decl}<workbook xmlns="${MAIN}" xmlns:r="${R}"><workbookPr defaultThemeVersion="166925"/><bookViews><workbookView activeTab="0"/></bookViews>
<sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Summary" sheetId="2" r:id="rId2"/><sheet name="Hidden" sheetId="3" state="hidden" r:id="rId3"/></sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Data!$A$1:$E$6</definedName><definedName name="Rate">0.1</definedName><definedName name="Regions" localSheetId="0">Data!$A$2:$A$3</definedName></definedNames>
<calcPr calcId="191029"/></workbook>`;

const wbRels = `${decl}<Relationships xmlns="${PKG}">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;

const rootRels = `${decl}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const types = `${decl}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`;

/** The fixture workbook's bytes. */
export function excelFixture(): Promise<Uint8Array> {
  return writeZip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/worksheets/sheet1.xml', data: sheet1 },
    { name: 'xl/worksheets/sheet2.xml', data: sheet2 },
    { name: 'xl/worksheets/sheet3.xml', data: sheet3 },
    { name: 'xl/theme/theme1.xml', data: theme },
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/sharedStrings.xml', data: shared }
  ]);
}
