export const DEFAULT_ANNOTATION_COLOR = 'yellow';
export const DEFAULT_ANNOTATION_STYLE = 'highlight';
export const ANNOTATION_STYLES = ['highlight', 'underline', 'strikethrough', 'squiggly', 'invert'] as const;
export type AnnotationStyle = (typeof ANNOTATION_STYLES)[number];

export { ANNOTATION_ORIGINS, type AnnotationOrigin } from '@bookorbit/types';

// `page` is a web note on a whole page of an image-based file (a comic or DjVu). It has no device
// counterpart and is never converted, so it is not one of the formats a position retry rebuilds.
export const ANNOTATION_POSITION_FORMATS = ['cfi', 'xpointer', 'pdf', 'kobo_span', 'page'] as const;
export type AnnotationPositionFormat = (typeof ANNOTATION_POSITION_FORMATS)[number];
export const ANNOTATION_RETRYABLE_POSITION_FORMATS = ['cfi', 'xpointer', 'pdf', 'kobo_span'] as const satisfies readonly AnnotationPositionFormat[];

export const ANNOTATION_POSITION_STATUSES = ['exact', 'repaired', 'failed', 'pending'] as const;
export type AnnotationPositionStatus = (typeof ANNOTATION_POSITION_STATUSES)[number];

// A PDF position KOReader uploaded: native page coordinates of the file it was made in. Web PDF
// positions are normalized rects instead and cannot be placed by KOReader as they are.
export const KOREADER_PDF_POSITION_PATTERN = '^\\{"page":-?[0-9]+,"x":';

/** The positions a device can place, and for page positions the one file they are valid in. */
export type AddPositionScope = { kind: 'formats'; formats: AnnotationPositionFormat[] } | { kind: 'koreaderPdf'; bookFileId: number };

export const ANNOTATION_SYNC_SOURCES = ['koreader', 'kobo'] as const;
export type AnnotationSyncSource = (typeof ANNOTATION_SYNC_SOURCES)[number];
