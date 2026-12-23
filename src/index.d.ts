// Type declarations for the public API (src/index.js). The spec is described in docs/API.md;
// its option names and values are validated at run time by checkSpec, which throws on any unknown key.

export type LeadName = 'I' | 'II' | 'III' | 'aVR' | 'aVL' | 'aVF' | 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6';
export type Layout = '3x4' | 'cabrera' | '6x2' | '12x1' | 'strip';
export type Theme = 'red' | 'pink' | 'green' | 'blue' | 'bw' | 'monitor';
export type PaperStyle = 'light' | 'grey' | 'night';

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
  heart?: Record<string, any>;
  rhythm?: Record<string, any>;
  segments?: Array<{ duration: number; heart?: Record<string, any>; rhythm?: Record<string, any> }>;
  noise?: false | { baseline?: number; baselineFreq?: number; muscle?: number; powerline?: number; powerlineFreq?: number; motion?: number; tremor?: number; tremorFreq?: number };
  leadReversal?: string;
  [key: string]: any;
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
  sim: { atrial: any[]; ventricular: any[]; spikes: any[]; segments: any[]; tStart: number; tEnd: number };
  beats: any[];
  measurements: Measurements;
  spec: ECGSpec;
}

export interface SourceLink { title: string; url: string; license?: string }
export interface Notes { summary?: string; source?: SourceLink; features?: string[] }

export interface RenderOptions {
  /** Called for each trace cell. Times are in seconds and SVG coordinates in mm. */
  onCell?: (cell: {
    lead: string; t0: number; t1: number; speed: number; gain: number;
    x: number; right: number; top: number; bottom: number; base: number;
  }) => void;
  layout?: Layout;
  rhythmLeads?: LeadName[];
  stripLeads?: LeadName[];
  rowDuration?: number;
  /** mm/s, default 25 */
  speed?: number;
  /** mm/mV, default 10 */
  gain?: number;
  theme?: Theme;
  paperStyle?: PaperStyle;
  title?: string;
  subtitle?: string;
  info?: string;
  header?: boolean;
  footer?: boolean;
  measurements?: boolean;
  lineWidth?: number;
  rowHeight?: number;
  /** Diagnosis summary and source link printed under the tracing; false to omit. */
  notes?: Notes | false;
  [key: string]: any;
}

export interface ReportOptions extends RenderOptions {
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
  duration?: number;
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
export function buildReport(ecg: ECG, ctx?: Record<string, any>): { sections: Array<{ heading: string; blocks: any[] }>; [key: string]: any };
export function describeTracing(ecg: ECG): any[];
/** Validates and normalises a spec; throws an Error listing the valid choices for any unknown key or value. */
export function checkSpec(spec: ECGSpec): ECGSpec;
export function deepMerge<A extends object, B extends object>(a: A, b: B): A & B;

export const PRESETS: Preset[];
export function getPreset(id: string): Preset | undefined;
/** Presets grouped by category, in catalogue order. */
export function presetCategories(): Record<string, Preset[]>;
export const DEFAULT_HEART: Record<string, any>;
export const DEFAULT_RHYTHM: Record<string, any>;
export const TERRITORIES: Record<string, any>;
export const FOCI: Record<string, any>;
export const LEADS: LeadName[];
