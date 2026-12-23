// Type declarations for the public API (src/index.js). The spec is described in docs/API.md;
// its option names and values are validated at run time by checkSpec, which throws on any unknown key.

export type LeadName = 'I' | 'II' | 'III' | 'aVR' | 'aVL' | 'aVF' | 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6';
export type Layout = '3x4' | 'cabrera' | '6x2' | '12x1' | 'strip';
export type Theme = 'red' | 'pink' | 'green' | 'blue' | 'bw' | 'monitor';
export type PaperStyle = 'light' | 'grey' | 'night';
export type Vector = [number,number,number];
export type Territory = 'septal'|'anteroseptal'|'anterior'|'anterolateral'|'extensive-anterior'|'lateral'|
  'high-lateral'|'inferior'|'inferolateral'|'inferoposterior'|'posterior'|'right-ventricular';
export type FocusName = 'RVOT'|'RV-apex'|'RV-free-wall'|'LVOT'|'LV-apex'|'LV-lateral'|
  'LV-posterior-fascicle'|'LV-anterior-fascicle'|'septal'|'biventricular';
export interface CustomFocus { axis: number; anterior: number; width?: number }
export type Focus = FocusName | CustomFocus;
export type Component = (
  | { type: 'g'; t: number; sl: number; sr: number; cusp?: number }
  | { type: 'p'; t0: number; t1: number; e0: number; e1: number }
) & ({ v: Vector; leads?: never } | { leads: Partial<Record<LeadName,number>>; v?: never }) & { tag?: string };
export interface Infarct {
  territory: Territory;
  stage?: 'hyperacute'|'acute'|'subacute'|'evolving'|'reperfused'|'old'|'ischemia'|'nstemi'|'aneurysm';
  size?: number; qWaves?: boolean; pseudo?: boolean; pattern?: 'biphasic'|'inverted';
}
export type Conditions = Partial<Record<
  'alternans'|'apicalHCM'|'arvc'|'bundgaard'|'crochetage'|'deWinter'|'dextroAxis'|'dextrocardia'|
  'diffuseIschemia'|'digoxin'|'earlyRepolarization'|'epsilon'|'hypercalcemia'|'hyperkalemia'|'hypocalcemia'|
  'hypokalemia'|'hypothermia'|'hypothyroid'|'leftMain'|'lowVoltage'|'paediatric'|'peS1Q3T3'|'pericarditis'|
  'raisedICP'|'sodiumChannel'|'tca'|'hyperkalaemia'|'hypokalaemia'|'hypercalcaemia'|'hypocalcaemia'|
  'diffuseIschaemia'|'earlyRepolarisation'|'pediatric', boolean|number>> &
  { brugada?: boolean|1|2; wellens?: boolean|'A'|'B' };
export interface HeartSpec {
  p?: { axis?: number; amplitude?: number; duration?: number; morphology?: 'normal'|'pulmonale'|'mitrale' };
  qrs?: { axis?: number; rotation?: number; amplitude?: number; duration?: number };
  t?: { amplitude?: number; axisShift?: number; anteriorShift?: number; width?: number; inverted?: boolean };
  st?: { vector?: Vector | {axis?: number; anterior?: number; mv?: number} | null };
  qt?: { qtc?: number; formula?: Measurements['qtcFormula'] };
  u?: { amplitude?: number };
  conduction?: {
    rbbb?: boolean|'incomplete'|'complete'; lbbb?: boolean; lafb?: boolean|number; lpfb?: boolean|number;
    wpw?: boolean|'left-lateral'|'posteroseptal'|'right-free-wall'|'anteroseptal'; ivcd?: boolean; mbbb?: boolean;
  };
  hypertrophy?: { lvh?: number; lvhStrain?: boolean; rvh?: number; rvhStrain?: boolean; lae?: boolean; rae?: boolean; septal?: number };
  infarcts?: Infarct[];
  conditions?: Conditions;
  extraComponents?: Component[];
}
export interface EctopyRule {
  type: 'PAC'|'PJC'|'PVC';
  pattern?: 'random'|'bigeminy'|'trigeminy'|'quadrigeminy'|'couplet'|'run'|'nsvt';
  probability?: number; coupling?: number; aberrancy?: boolean|'auto'; focus?: Focus|Focus[];
  focusAxis?: number; multifocal?: boolean; interpolated?: boolean; runLength?: number;
  runRate?: number; pAxis?: number; ensure?: boolean;
}
export interface RhythmSpec {
  atrial?: {
    mechanism?: 'sinus'|'ectopic'|'wandering'|'mat'|'flutter'|'fibrillation'|'none'|'af'|'afib'|'wap';
    rate?: number; variability?: number; rsa?: number; respRate?: number; pAxis?: number|null;
    foci?: number[]|null; pause?: { probability?: number; duration?: number; ensure?: boolean }|null;
    exitBlock?: number; flutterRate?: number; flutterType?: 'typical'|'reverse'; flutterAmplitude?: number;
    fibAmplitude?: number; reentry?: boolean; fibFrequency?: number;
  };
  av?: {
    block?: 'none'|'first'|'wenckebach'|'mobitz2'|'fixed'|'variable'|'high-grade'|'complete'|'chb'|false;
    pr?: number; ratio?: number; cycle?: number; increment?: number; erp?: number; ashman?: boolean;
    afRate?: number; afIrregularity?: number; dropProbability?: number;
  };
  escape?: { junctional?: number; ventricular?: number; junctionalEnabled?: boolean; ventricularEnabled?: boolean;
    ventricularFocus?: Focus; retrogradeP?: boolean };
  ventricular?: {
    mechanism?: 'none'|'vt'|'polymorphic-vt'|'torsades'|'bidirectional'|'aivr'|'junctional'|'vf'|'ventricular-flutter'|'asystole';
    rate?: number; focus?: Focus; retrogradeP?: 'none'|'before'|'buried'|'after'|false; vfAmplitude?: number;
  };
  pacing?: { mode?: 'none'|'AAI'|'VVI'|'DDD'|'AOO'|'VOO'|false; rate?: number; avDelay?: number;
    captureFailure?: number; ensureCaptureFailure?: boolean; senseFailure?: number; spikeAmplitude?: number; bipolar?: boolean };
  ectopy?: EctopyRule[];
}
export interface SegmentSpec { duration?: number; heart?: HeartSpec; rhythm?: RhythmSpec }

/** An ECG description: heart model, rhythm, optional segments, noise and lead reversal. See docs/API.md. */
export interface ECGSpec {
  recording?: {
    contact?: 'disconnected' | 'intermittent' | 'pop';
    electrode?: 'RA' | 'LA' | 'LL' | 'RL' | 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6';
    movement?: 'CPR' | 'transport' | 'Parkinsonian tremor';
    start?: number; end?: number;
    gainError?: number; offset?: number; clip?: number;
    highPass?: number; lowPass?: number;
    placement?: 'V3-V4 swap' | 'V5-V6 swap' | 'V4 too lateral' | 'V5 too medial';
  };
  physiology?: {
    age?: 'neonatal' | 'infant' | 'child' | 'adolescent';
    habitus?: 'slender' | 'broad';
    orientation?: number; breathing?: number; breaths?: number;
    qtAdaptation?: number;
    ischaemia?: 'increasing' | 'resolving';
    blockRate?: number; blockSide?: 'RBBB' | 'LBBB';
    preExciteEvery?: number; fusionShare?: number;
    trackingLimit?: number; pacingSite?: 'RV-apex' | 'RVOT' | 'LV-apex';
  };
  duration?: number;
  seed?: number;
  fs?: number;
  heart?: HeartSpec;
  rhythm?: RhythmSpec;
  segments?: SegmentSpec[];
  noise?: false | { baseline?: number; baselineFreq?: number; muscle?: number; powerline?: number; powerlineFreq?: number; motion?: number; tremor?: number; tremorFreq?: number };
  leadReversal?: 'none'|'LA-RA'|'LA-LL'|'RA-LL'|'V1-V2'|'precordial-reversed'|'V1V2-high'|false;
}

export interface Measurements {
  ventricularRate: number | null;
  atrialRate: number | null;
  retrogradeP: boolean;
  mixedAtrial: boolean;
  pr: number | null;
  qrs: number | null;
  qt: number | null;
  qtc: number | null;
  qtcFormula: 'bazett' | 'fridericia' | 'framingham' | 'hodges';
  pAxis: number | null;
  qrsAxis: number | null;
  tAxis: number | null;
  beatCounts: Record<string, number>;
}

export interface ModelLandmark {
  kind: 'P-onset'|'P-end'|'QRS-onset'|'J'|'T-centre'|'T-end'|'U-centre'|'Delta-centre'|'A-spike'|'V-spike';
  t: number; sample: number; seg: number;
  source: 'atrial'|'beats'|'spikes'; eventIndex: number;
}
export type DisplayLead = LeadName | `-${LeadName}`;
export interface LeadLandmark {
  kind: 'Q'|'QS'|'R'|'S'|'ST60'; lead: DisplayLead; beatIndex: number;
  t: number; sample: number; seg: number; mv: number; delta: number;
}
export function leadLandmarks(ecg: ECG, lead: DisplayLead): LeadLandmark[];

export interface AtrialEvent {
  t: number; seg: number; kind: 'sinus'|'ectopic'|'pac'|'retrograde'|'flutter'|'fib'|'paced';
  conducted: boolean; pr?: number; axis?: number; prOffset?: number; shape?: number; waveDuration?: number;
  aberrancy?: boolean|'auto';
}
export interface VentricularEvent {
  t: number; seg: number; kind: 'ventricular'|'conducted'|'aberrant'|'junctional'|'fusion'|'paced';
  rr: number; rrQT: number; pr?: number; focus?: Focus; escape?: boolean; override?: boolean;
  interpolated?: boolean; ectopic?: boolean; fast?: boolean; unsensed?: boolean; alternans?: boolean;
  preexcitation?: number; torsadesPhase?: number; amplitude?: number; fusion?: number;
  retrogradeP?: 'none'|'before'|'buried'|'after';
}
export interface PacingSpike { t: number; seg: number; chamber: 'A'|'V' }
type ResolvedHeart = Required<HeartSpec> & { explicit: { qrsDuration: boolean; qtc: boolean } };
export interface Beat extends VentricularEvent {
  qrsDuration: number; qt: number; components: Component[]; heart: ResolvedHeart;
}
export interface Simulation {
  atrial: AtrialEvent[]; ventricular: VentricularEvent[]; spikes: PacingSpike[];
  segments: Array<{ index: number; start: number; end: number; heart: ResolvedHeart; rhythm: Required<RhythmSpec> }>;
  tStart: number; tEnd: number;
}

export interface ECG {
  landmarks: ModelLandmark[];
  /** Optional pre-recording dipole, in left, inferior and posterior coordinates. */
  vector?: { xyz: [Float32Array, Float32Array, Float32Array]; projection: Record<LeadName, [number, number, number]> };
  /** Signals in mV, one sample per 1/fs seconds. */
  leads: Record<LeadName, Float32Array>;
  fs: number;
  duration: number;
  seed: number;
  /** Every atrial and ventricular event, spikes and segments: use it to build answer keys. */
  sim: Simulation;
  beats: Beat[];
  measurements: Measurements;
  spec: ECGSpec;
}

export interface SourceLink { title: string; url: string; license?: string }
export interface Notes { summary?: string; source?: SourceLink; features?: string[] }

export interface RenderOptions {
  /** Called for each trace cell. Times are in seconds and SVG coordinates in mm. */
  onCell?: (cell: {
    lead: DisplayLead; t0: number; t1: number; speed: number; gain: number; timeLabel?: boolean;
    x: number; right: number; top: number; bottom: number; base: number;
  }) => void;
  layout?: Layout;
  rhythmLeads?: DisplayLead[];
  stripLeads?: DisplayLead[];
  rowDuration?: number;
  duration?: number;
  margin?: number;
  filterLabel?: string;
  /** mm/s, default 25 */
  speed?: number;
  /** mm/mV, default 10 */
  gain?: number;
  theme?: Theme | Partial<Record<'bg'|'major'|'minor'|'trace'|'text'|'cal'|'link',`#${string}`>>;
  paperStyle?: PaperStyle;
  title?: string;
  subtitle?: string;
  info?: string;
  header?: boolean|'compact';
  footer?: boolean;
  measurements?: boolean;
  lineWidth?: number;
  rowHeight?: number;
  /** Diagnosis summary and source link printed under the tracing; false to omit. */
  notes?: Notes | false;
}

export interface ReportOptions extends RenderOptions {
  /** Optional source and case reference printed on a fillable review sheet. */
  reviewReference?: string;
  /** Print the tracing at 1:1 scale on overlapping A4 pages, then the report. */
  trueScale?: boolean;
  category?: string;
  description?: string;
  presetId?: string;
  presetVersion?: number;
  spec?: ECGSpec;
  generatedAt?: Date;
}

export interface Preset {
  id: string;
  version: number;
  name: string;
  category: string;
  spec: ECGSpec;
  display: RenderOptions;
  description: string;
  summary?: string;
  source?: SourceLink;
  features?: string[];
}

export interface CreateECGOptions extends RenderOptions {
  preset?: string;
  presetVersion?: number;
  spec?: ECGSpec;
  seed?: number;
  stripDuration?: number;
}

export function createECG(options?: CreateECGOptions): { svg: string; ecg: ECG; spec: ECGSpec; preset: Preset | null };
export function generateECG(spec?: ECGSpec): ECG;
export function generateECG(spec: ECGSpec, options: { includeVector: true }): ECG & { vector: NonNullable<ECG['vector']> };
export function generateECG(spec: ECGSpec, options: { includeVector?: boolean }): ECG;
export function resolveDisplay(options?: RenderOptions, preset?: RenderOptions): RenderOptions &
  Required<Pick<RenderOptions, 'layout'|'speed'|'gain'|'theme'|'paperStyle'|'rowDuration'|'rhythmLeads'|'stripLeads'>>;
export function renderSVG(ecg: ECG, opts?: RenderOptions): string;
export function renderPDF(ecg: ECG, opts?: ReportOptions & { reviewSheet?: boolean }): Uint8Array;
export function renderPDFCollection(
  items: Array<{ ecg: ECG; opts: ReportOptions }>,
  meta?: { title?: string; deflate?: (bytes: Uint8Array) => Uint8Array; reviewSheet?: boolean; trueScale?: boolean; generatedAt?: Date },
): Uint8Array;
export function renderReportHTML(ecg: ECG, opts?: ReportOptions & { pageTheme?: 'light' | 'dark'; pdfBytes?: Uint8Array; fileBase?: string }): string;
export interface TracingFindings { label: string; groups: Array<{name: string; items: string[]}> }
export type ReportBlock =
  | {kind:'text'; text:string; bold?:boolean}
  | {kind:'table'; head:string[]; rows:string[][]}
  | {kind:'link'; label:string; url:string; note?:string}
  | {kind:'code'; text:string}
  | {kind:'list'; title:string; items:string[]}
  | {kind:'findings'; title:string; segments:TracingFindings[]};
export interface Report {
  title:string; category:string; generatedAt:Date; appName:string; version:string; disclaimer:string;
  sections: Array<{heading:string; blocks:ReportBlock[]}>;
}
export type ReportContext = Pick<ReportOptions,'title'|'category'|'description'|'notes'|'presetId'|'presetVersion'|'spec'|'generatedAt'>
  & { display?: RenderOptions; appName?: string };
export function buildReport(ecg: ECG, ctx?: ReportContext): Report;
export function describeTracing(ecg: ECG): TracingFindings[];
/** Validates and normalises a spec; throws an Error listing the valid choices for any unknown key or value. */
export function checkSpec(spec?: ECGSpec): ECGSpec;
export function deepMerge<A extends object, B extends object>(a: A, b: B): A & B;

export const PRESETS: Preset[];
export function getPreset(id: string): Preset | undefined;
/** Presets grouped by category, in catalogue order. */
export function presetCategories(): Record<string, Preset[]>;
export const DEFAULT_HEART: Required<HeartSpec>;
export const DEFAULT_RHYTHM: Required<RhythmSpec>;
export const TERRITORIES: Record<Territory, Vector>;
export const FOCI: Record<FocusName, Required<CustomFocus> & {fascicular?: 'lafb'|'lpfb'}>;
export const LEADS: LeadName[];
