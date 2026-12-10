/**
 * Chart kinds.
 *
 * - `bar`, `line`, `area` and `scatter` are cartesian: categories along one axis, values along
 *   the other, and series may mix them (a combo chart). A scatter chart whose series carry
 *   numeric `x` values plots them on a numeric x axis instead.
 * - `bubble` plots `x`, `y` (the values) and `sizes` per series.
 * - `pie` and `donut` draw the first visible series, one slice per category.
 * - `radar` draws each series as a polygon over one spoke per category.
 * - `waterfall` draws the first series as running increases and decreases.
 * - `histogram` bins every value of the visible series; `box` draws one box and whiskers per series.
 * - `funnel` and `treemap` draw the first series, one bar or rectangle per category.
 * - `slope` joins each category's value in the first series (before) to the second (after).
 * - `likert` draws each category (a question) as one diverging bar of the series (answers,
 *   most negative first), as shares of the question's total.
 * - `parliament` draws the first series as seats in a hemicycle, one colour per category.
 * - `sunburst` draws `tree` as rings from the centre out (or, without a tree, the first series
 *   as one ring); a `treemap` with a `tree` nests each group's rectangles inside it.
 * - `sankey` draws `links` as flows between columns of nodes.
 * - `streamgraph` stacks areas symmetrically around a center baseline (silhouette offset).
 * - `barrace` reads each category as a time point and each series as a name, and draws the
 *   top `raceTopN` names at one moment as ranked horizontal bars (an animated ranking).
 * - `choropleth` shades the regions of a registered map (`map`) by the first series, each
 *   category naming a region by id (ISO alpha-3 for countries) or name.
 */
export type ChartType =
	| 'bar'
	| 'line'
	| 'area'
	| 'scatter'
	| 'bubble'
	| 'pie'
	| 'donut'
	| 'radar'
	| 'waterfall'
	| 'histogram'
	| 'box'
	| 'funnel'
	| 'treemap'
	| 'slope'
	| 'likert'
	| 'parliament'
	| 'sunburst'
	| 'sankey'
	| 'streamgraph'
	| 'barrace'
	| 'choropleth';

/** How a series is drawn in a cartesian chart. */
export type ChartSeriesType = 'bar' | 'line' | 'area' | 'scatter';

/** One data value; `null` is a gap (missing value). */
export type ChartValue = number | null;

/** Point marker shapes for line, area and scatter series. */
export type ChartMarker = 'circle' | 'square' | 'diamond' | 'triangle' | 'cross' | 'none';

/** Trendline fits (as in spreadsheets). */
export type ChartTrendlineType = 'linear' | 'exponential' | 'logarithmic' | 'power' | 'polynomial' | 'moving-average';

export interface ChartTrendline {
	type: ChartTrendlineType;
	/** Polynomial order, 2–6 (default 2). */
	order?: number;
	/** Moving-average period, 2 or more (default 2). */
	period?: number;
	/** Extend the line this many x units past the last point (default 0). */
	forward?: number;
	/** Extend the line this many x units before the first point (default 0). */
	backward?: number;
	/** Force the line through this y at x = 0 (linear, polynomial and exponential only). */
	intercept?: number | null;
	/** Write the fitted equation on the chart. */
	showEquation?: boolean;
	/** Write R² on the chart. */
	showR2?: boolean;
	/** Legend name (default: e.g. "Linear (Sales)"). */
	name?: string;
	/** CSS colour (default: the series colour). */
	color?: string;
}

/** How error amounts are worked out (as in spreadsheets: Excel's `c:errValType`). */
export type ChartErrorBarType = 'fixed' | 'percent' | 'stddev' | 'stderr' | 'custom';

/**
 * Error bars on a series (Excel's `c:errBars`). Amounts are in data units and drawn from each
 * point, except `stddev`, which is drawn around the series mean as Excel does.
 */
export interface ChartErrorBars {
	/**
	 * - `fixed`: the same amount at every point (`value`, default 1).
	 * - `percent`: `value` percent of each point's value (default 5).
	 * - `stddev`: `value` standard deviations of the series (default 1), around the series mean.
	 * - `stderr`: the standard error of the series (sample standard deviation / √n) at every point.
	 * - `custom`: per-point amounts from `plus` and `minus`.
	 */
	type: ChartErrorBarType;
	/** The amount for `fixed`, `percent` and `stddev` (see `type` for defaults). */
	value?: number;
	/** Custom amounts above each point (0 or more; `null`: none). */
	plus?: ChartValue[];
	/** Custom amounts below each point (0 or more; `null`: none). Defaults to `plus`. */
	minus?: ChartValue[];
	/** Which way the bars go (default `both`). */
	direction?: 'both' | 'plus' | 'minus';
	/** Draw end caps (default `true`). */
	cap?: boolean;
}

export interface ChartSeries {
	/** Stable id (unique within the chart). */
	id: string;
	name: string;
	/** One value per category (the y values of a scatter or bubble chart). */
	values: ChartValue[];
	/** CSS colour (default: the palette colour for the series' position). */
	color?: string;
	/** Overrides the chart type for this series (cartesian charts only). */
	type?: ChartSeriesType;
	/** Hidden series keep their data but are not drawn or scaled. */
	hidden?: boolean;
	/** Plot against the secondary value axis (on the right). */
	axis?: 'primary' | 'secondary';
	/** Numeric x per category (scatter and bubble charts). */
	x?: ChartValue[];
	/** Bubble sizes per category (bubble charts; area is proportional to size). */
	sizes?: ChartValue[];
	/** Colour overrides per category (`null` keeps the series colour). */
	pointColors?: (string | null)[];
	/** Point marker (default: circles on lines when `points` is on). */
	marker?: ChartMarker;
	/** Line interpolation for this series (default: the chart's `curve`). */
	curve?: ChartCurve;
	/** Value labels for this series (default: the chart's `dataLabels`). */
	dataLabels?: boolean;
	/** How this series' data labels are written (default: the value axis format). */
	format?: ChartNumberFormat;
	/** Fitted lines drawn over the series. */
	trendlines?: ChartTrendline[];
	/** Error bars along the value axis (bar, line, area and scatter series). */
	errorBars?: ChartErrorBars;
	/** Error bars along the numeric x axis (scatter charts with x values). */
	xErrorBars?: ChartErrorBars;
	/** A label pinned to each point that matters, one per category (null: none). Bar, line, area and scatter charts. */
	callouts?: (string | null)[];
}

/**
 * One node of a chart's hierarchy: a leaf with a `value`, or a group with `children` (whose
 * value is the sum of its leaves). Sibling names are unique, so a path of names finds a node.
 */
export interface ChartTreeNode {
	name: string;
	/** Leaves only: 0 or more. */
	value?: number;
	children?: ChartTreeNode[];
	/** CSS colour (default: the palette colour of its top-level group, lighter further in). */
	color?: string;
}

/** One flow of a Sankey diagram, from one named node to another. */
export interface ChartLink {
	source: string;
	target: string;
	/** Above 0. */
	value: number;
	/** CSS colour (default: by `sankeyLinkColor`). */
	color?: string;
}

/** What colours each flow of a Sankey diagram: its source node, its target node, or grey. */
export type ChartSankeyLinkColor = 'source' | 'target' | 'gray';

/** Which axis a reference line or band is measured on: the value axis, the secondary value axis, or the numeric x axis of a scatter or bubble chart. */
export type ChartReferenceAxis = 'y' | 'y2' | 'x';

/** A line across the plot at one value: a target, a floor, an average. */
export interface ChartReferenceLine {
	value: number;
	label?: string;
	/** Default `y`. */
	axis?: ChartReferenceAxis;
	/** CSS colour (default: the theme's text colour). */
	color?: string;
}

/** A band across the plot between two values: a target range. */
export interface ChartReferenceBand {
	from: number;
	to: number;
	label?: string;
	/** Default `y`. */
	axis?: ChartReferenceAxis;
	/** CSS colour (default: the theme's text colour, faint). */
	color?: string;
}

export interface ChartNumberFormat {
	/** `number` (default), `percent` (0.25 → 25%), `currency` or `compact` (1.2K). */
	style?: 'number' | 'percent' | 'currency' | 'compact';
	/** Fixed decimals (default: as many as the ticks need, up to 2). */
	decimals?: number;
	/** ISO currency code for `currency` (default `USD`). */
	currency?: string;
	prefix?: string;
	suffix?: string;
	/**
	 * A spreadsheet format code such as `#,##0.0,,"M"` or `0.0%;[Red]-0.0%`. When set it
	 * wins over the other fields. Supports sections (positive;negative;zero), digit
	 * placeholders, thousands separators and scaling, percent, scientific and literal text.
	 */
	code?: string;
}

export interface ChartAxis {
	/** Draw the axis line, ticks and labels (default `true`). */
	show: boolean;
	title: string;
	/** Fixed lower bound (default: from the data, including 0 for bars and areas). */
	min: number | null;
	/** Fixed upper bound (default: from the data). */
	max: number | null;
	/** Fixed distance between ticks (default: a round number from the plot size). */
	step: number | null;
	/** Grid lines at each tick (default: on for the value axis). */
	gridlines: boolean;
	/** How tick and data labels are written (value axes, and the x axis of scatter charts). */
	format: ChartNumberFormat;
	/**
	 * Category axis only: `date` reads the categories as dates (ISO `2024-03-01`, `2024-03`,
	 * `2024`), labels them with calendar steps that fit, and thins the rest.
	 */
	kind?: 'category' | 'date';
	/**
	 * Value axes (and the numeric x axis of scatter and bubble charts): `log` spaces ticks by
	 * powers of `logBase`. Values of 0 or less cannot be drawn and are skipped. Not allowed with
	 * percent stacking. Absent means `linear`.
	 */
	scale?: 'linear' | 'log';
	/** Base of a logarithmic axis, 2–1000 (default 10). */
	logBase?: number;
	/** Run the axis the other way: values from the top down, or categories from right to left. */
	reverse?: boolean;
}

/**
 * Where the legend goes. `direct` names each line or area series at the end of its line, in its
 * colour, instead of a legend box (vertical line and area charts; others, and charts too narrow for
 * the names, draw the legend at the top).
 */
export type ChartLegendPosition = 'top' | 'bottom' | 'left' | 'right' | 'direct';

export interface ChartLegend {
	show: boolean;
	position: ChartLegendPosition;
}

export type ChartStacking = 'none' | 'stacked' | 'percent';
export type ChartOrientation = 'vertical' | 'horizontal';
export type ChartCurve = 'linear' | 'smooth' | 'step';
export type ChartRadarGraticule = 'polygon' | 'circle';
export type ChartLikertNeutral = 'split' | 'separate';
export type ChartLikertSort = 'none' | 'positive' | 'negative';
/** Where bar labels go: `auto` puts them outside, or centred on stacked segments, and drops ones that do not fit. */
export type ChartLabelPosition = 'auto' | 'inside' | 'outside' | 'center';

/** A whole chart: data plus presentation. Plain JSON, safe to persist. */
export interface ChartSpec {
	version: 1;
	type: ChartType;
	title: string;
	subtitle: string;
	/** Category labels (the x axis, or pie slices). */
	categories: string[];
	series: ChartSeries[];
	/** The category axis (or the numeric x axis of a scatter or bubble chart). */
	xAxis: ChartAxis;
	/** The value axis. */
	yAxis: ChartAxis;
	/** The secondary value axis, drawn on the right when a visible series uses it. */
	yAxis2: ChartAxis;
	legend: ChartLegend;
	/** Stack bars and areas (`percent` scales each category to 100%). */
	stacking: ChartStacking;
	/** `horizontal` draws bars sideways (bar charts only). */
	orientation: ChartOrientation;
	/** Line and area interpolation. */
	curve: ChartCurve;
	/** Dots on line and area series. */
	points: boolean;
	/** Value labels on bars, points and slices. */
	dataLabels: boolean;
	/** Where bar value labels go. */
	labelPosition: ChartLabelPosition;
	/** Series colours in order (cycled through lighter and darker shades once used up). */
	palette: string[];
	/** Donut hole as a fraction of the radius (0–0.9). */
	innerRadius: number;
	/** Empty space between category groups, as a fraction of the category width (0–0.9). */
	gapWidth: number;
	/** How much bars in a group overlap, as a fraction of a bar's width (-1 to 1; negative is a gap). */
	overlap: number;
	/** Histogram bin count (`null`: √n, between 1 and 100). */
	bins: number | null;
	/** Waterfall: append a running-total bar (categories labelled "total" are always totals). */
	showTotal: boolean;
	/** Radar: number of evenly spaced rings from the value axis minimum to its maximum, 1–50 (`null`: round-number rings). */
	radarTicks: number | null;
	/** Radar: rings drawn as polygons through the spokes or as circles. */
	radarGraticule: ChartRadarGraticule;
	/** A source or footnote, written under the chart. */
	note: string;
	/**
	 * The marks the chart is about; the rest are drawn muted. Each entry names a category
	 * (label) or a series (name or id). A point stays bright when its category or its series
	 * is named; whole lines and areas are muted only when another series is named.
	 */
	highlight: string[];
	/** Targets, floors and averages across the plot (bar, line, area, scatter and bubble charts). */
	referenceLines: ChartReferenceLine[];
	/** Target ranges across the plot (bar, line, area, scatter and bubble charts). */
	referenceBands: ChartReferenceBand[];
	/** A one-series bar, line, area or scatter chart colours each category from the palette (and the legend lists categories). */
	varyColors: boolean;
	/** Likert, with an odd number of answers: the middle one straddles the centre line (`split`) or is drawn apart on the right (`separate`). */
	likertNeutral: ChartLikertNeutral;
	/** Likert: order the questions by agreement (`positive`), by disagreement (`negative`) or as given (`none`). */
	likertSort: ChartLikertSort;
	/** Parliament: the sweep of the hemicycle in degrees, 90–360. */
	parliamentArc: number;
	/** Parliament: seats needed for a majority, drawn as a line (`null`: half of the seats plus one). */
	parliamentMajority: number | null;
	/** Parliament: the caption under the seat total ("" writes "seats"). */
	parliamentLabel: string;
	/**
	 * Grouped data (treemaps and sunbursts). When set it is the chart's data: the categories are
	 * its top-level names and the first series holds their totals, so other types draw the totals.
	 */
	tree: ChartTreeNode[];
	/** Sunburst: the caption under the total in the centre ("" for none). */
	sunburstLabel: string;
	/**
	 * Flows between named nodes (Sankey diagrams). When set they are the chart's data: the
	 * categories are the nodes (in `sankeyNodes` order) and the first series holds how much flows
	 * through each (the larger of in and out), so other types draw those amounts.
	 */
	links: ChartLink[];
	/** Sankey: the order nodes are listed and stacked in (default: as the links first name them). */
	sankeyNodes: string[];
	/** Sankey: what colours each flow. */
	sankeyLinkColor: ChartSankeyLinkColor;
	/** Bar race: how many bars each moment shows, 1–30. */
	raceTopN: number;
	/** Choropleth: the registered map to draw (see `registerChartMap`; `@pixerate/editor/chart-maps` has `europe`). */
	map: string;
	/** Choropleth: number of equal colour classes between the smallest and largest value, 2–9. */
	mapSteps: number;
	/** Choropleth: class breaks in ascending order, instead of `mapSteps` ([] for none). */
	mapThresholds: number[];
	/**
	 * Draw the chart in 3-D (#795): bar, line and area charts as solid bars and ribbons seen from
	 * this angle, by a renderer that draws 3-D (`@pixerate/editor/three`); others draw it flat.
	 * Absent: a flat chart. Office 3-D charts import with it.
	 */
	view3d?: ChartView3d;
	/**
	 * Small multiples (#567): split a bar, line or area chart into a grid of matching panels, one
	 * per series or per category. Absent: one chart.
	 */
	facet?: ChartFacet;
}

/** Which way small multiples split the chart: one panel per series, or one per category. */
export type ChartFacetBy = 'series' | 'category';

/** A chart drawn as a grid of matching panels (small multiples). */
export interface ChartFacet {
	/** `series`: one panel per visible series, titled in its colour. `category`: one panel per category, holding every series. */
	by: ChartFacetBy;
	/** Panels per row, 1–12, or `null` to fit as many as the width allows (fewer when the chart is narrow). */
	columns: number | null;
	/** Every panel uses the same value range so heights compare across panels (default `true`); `false` fits each panel to its own data. */
	sharedY: boolean;
}

/** How a 3-D chart is seen (Office's `view3D`: `rotY`, `rotX`, `depthPercent`). */
export interface ChartView3d {
	/** Turn around the vertical axis, degrees 0–360 (default 20). */
	azimuth: number;
	/** Height of the eye above the floor, degrees 0–90 (default 15). */
	elevation: number;
	/** Depth of the bars and ribbons as a multiple of the bar width, 0.2–20 (default 1). */
	depth: number;
	/**
	 * Draw the first series as particles (#806): each category a layer of grains, one per `unit`
	 * (default a round unit for about 600 grains), layers in `order` from the floor up.
	 */
	particles?: ChartView3dParticles;
	/** Sculpt area tops with seeded noise (#807); no thickness changes by more than `amount`. */
	relief?: ChartView3dRelief;
}

export interface ChartView3dParticles {
	unit?: number;
	order?: 'categories' | 'largest-first' | 'smallest-first';
}

export interface ChartView3dRelief {
	/** Largest change to a thickness, as a fraction of the value, 0–0.25 (default 0.04). */
	amount?: number;
	/** Noise frequency per category width, 0.1–20 (default 1.5). */
	scale?: number;
	/** Octaves of noise, 1–8 (default 4). */
	octaves?: number;
	seed?: number;
}

/** What a click selects. */
export type ChartSelection =
	| { kind: 'chart' }
	| { kind: 'title' }
	| { kind: 'subtitle' }
	| { kind: 'legend' }
	| { kind: 'axis'; axis: 'x' | 'y' | 'y2' }
	| { kind: 'series'; seriesId: string }
	| { kind: 'point'; seriesId: string; index: number }
	| { kind: 'category'; index: number }
	| { kind: 'trendline'; seriesId: string; index: number };

/** Colours and type used to lay out a chart. Any CSS colour strings work. */
export interface ChartTheme {
	/** Fill behind the chart (`transparent` lets the page show through). */
	background: string;
	/** The page colour: slice separators and hollow points (set it when `background` is transparent). */
	surface: string;
	text: string;
	mutedText: string;
	grid: string;
	axis: string;
	/** Outline drawn around the selected mark. */
	selection: string;
	/** Waterfall increases. */
	positive: string;
	/** Waterfall decreases. */
	negative: string;
	fontFamily: string;
	fontSize: number;
	titleSize: number;
}

export interface ChartRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** What a mark is, for styling and tests. */
export type ChartMarkRole =
	| 'background'
	| 'title'
	| 'subtitle'
	| 'grid'
	| 'axis'
	| 'tick'
	| 'tick-label'
	| 'axis-title'
	| 'bar'
	| 'line'
	| 'area'
	| 'point'
	| 'slice'
	| 'cell'
	| 'box'
	| 'whisker'
	| 'outlier'
	| 'connector'
	| 'trendline'
	| 'trendline-label'
	| 'error-bar'
	| 'data-label'
	| 'legend-swatch'
	| 'legend-label'
	| 'drag-readout'
	| 'reference-line'
	| 'reference-band'
	| 'reference-label'
	| 'callout'
	| 'node'
	| 'race-time'
	| 'region'
	| 'map-land'
	| 'link'
	| 'note'
	| 'facet-title'
	| 'selection'
	| 'empty';

interface ChartMarkBase {
	/** Unique within the scene (a stable key for frameworks). */
	key: string;
	role: ChartMarkRole;
	/** What clicking this mark selects (none: not clickable). */
	target?: ChartSelection;
	/** Mark belongs to the current selection. */
	selected?: boolean;
	opacity?: number;
}

export interface ChartRectMark extends ChartMarkBase {
	kind: 'rect';
	x: number;
	y: number;
	width: number;
	height: number;
	fill: string;
	stroke?: string;
	strokeWidth?: number;
	radius?: number;
}

export interface ChartPathMark extends ChartMarkBase {
	kind: 'path';
	d: string;
	fill?: string;
	stroke?: string;
	strokeWidth?: number;
	dash?: string;
}

export interface ChartCircleMark extends ChartMarkBase {
	kind: 'circle';
	cx: number;
	cy: number;
	r: number;
	fill: string;
	stroke?: string;
	strokeWidth?: number;
}

export interface ChartLineMark extends ChartMarkBase {
	kind: 'line';
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	stroke: string;
	strokeWidth?: number;
	dash?: string;
}

export interface ChartTextMark extends ChartMarkBase {
	kind: 'text';
	x: number;
	y: number;
	text: string;
	anchor: 'start' | 'middle' | 'end';
	/** Vertical alignment of the text box to `y`. */
	baseline: 'top' | 'middle' | 'bottom';
	size: number;
	weight?: number;
	fill: string;
	/** Degrees, around (x, y). */
	rotate?: number;
}

export type ChartMark = ChartRectMark | ChartPathMark | ChartCircleMark | ChartLineMark | ChartTextMark;

/** Maps between data values and scene pixels along one axis of the plot. */
export interface ChartValueScale {
	/** `y` for vertical charts, `x` for horizontal bars and the numeric x axis of scatter charts. */
	axis: 'x' | 'y';
	domain: [number, number];
	range: [number, number];
	ticks: number[];
	/** Set when the axis is logarithmic: values map by their logarithm in this base. */
	logBase?: number;
}

/**
 * The category bands of a bar, line or area chart: `count` equal bands of the category axis,
 * from `start` for `length` pixels (the last category first when `reverse` is set).
 */
export interface ChartCategoryScale {
	/** `x` for vertical charts, `y` for horizontal bars. */
	axis: 'x' | 'y';
	start: number;
	length: number;
	count: number;
	reverse: boolean;
}

/** Something the layout had to leave out or shorten, as a sentence (for agents and screen readers). */
export interface ChartWarning {
	code: 'labels-hidden' | 'labels-truncated' | 'legend-truncated' | 'points-decimated' | 'values-skipped' | 'data-labels-hidden' | 'type-fallback' | 'annotations-skipped' | 'highlight-unmatched' | 'legend-moved' | 'facets-skipped' | 'panels-small';
	message: string;
}

/** A laid-out chart: drawing primitives in scene pixels, ready for SVG, canvas or anything else. */
export interface ChartScene {
	width: number;
	height: number;
	/** The plot area (inside the axes). Empty for pies. */
	plot: ChartRect;
	/** Draw in order. */
	marks: ChartMark[];
	/** The value scale of a cartesian chart (absent for pies and empty charts). */
	valueScale?: ChartValueScale;
	/** The secondary value scale, when a visible series uses it. */
	valueScale2?: ChartValueScale;
	/** The numeric x scale of a scatter or bubble chart with x values. */
	xScale?: ChartValueScale;
	/** The category bands of a bar, line or area chart. */
	categoryScale?: ChartCategoryScale;
	/** Percent-stacked: values are shown as shares, so dragging is disabled. */
	percent: boolean;
	theme: ChartTheme;
	/** What was left out or shortened (hidden labels, decimated lines, …). */
	warnings: ChartWarning[];
}

export interface ChartIssue {
	path: string;
	message: string;
	/** 1-based source line, for text formats such as Mermaid. */
	line?: number;
}
