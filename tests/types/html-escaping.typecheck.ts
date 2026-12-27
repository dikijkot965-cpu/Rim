import { escapeAttr, escapeHtml, escapeJsString } from '../../src/core/html.ts';

const unknownValue: unknown = { toString: () => '<script>' };
const html: string = escapeHtml(unknownValue);
const attribute: string = escapeAttr(unknownValue);
const scriptString: string = escapeJsString(unknownValue);

void [html, attribute, scriptString];
