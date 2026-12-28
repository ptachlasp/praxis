/**
 * The calendar's view icons (0.8.11, option C from the canvas "Praxis sequences"): a page with a
 * filled band across the top and a big number in the white area below, drawn as shapes so it looks
 * the same in every theme and font. 1 (Day), 7 (Week), 30 (Month) and lines (Agenda).
 * Obsidian's icon set has no numbered pages, hence our own.
 */

export type PageKind = "1" | "7" | "30" | "lines";

const NS = "http://www.w3.org/2000/svg";

/** The page: an outline, and the band across its top. */
const FRAME = "M4 1.6h8a2.4 2.4 0 0 1 2.4 2.4v8.4a2.4 2.4 0 0 1-2.4 2.4H4a2.4 2.4 0 0 1-2.4-2.4V4A2.4 2.4 0 0 1 4 1.6z";
const BAND = "M1.6 4.6V4A2.4 2.4 0 0 1 4 1.6h8A2.4 2.4 0 0 1 14.4 4v.6z";

/**
 * The marks in the white area (y 4.6 to 14.2, inside the outline), centred on 9.4. The numbers are
 * filled outlines from Inter SemiBold (SIL Open Font Licence), so they look the same in every font.
 * The 1 sits between centred on its stem and centred as a whole, which looks right by eye.
 */
const NUMBERS: Record<Exclude<PageKind, "lines">, string> = {
  "1": "M7.65 5.90L9.04 5.90L9.04 12.90L7.80 12.90L7.80 7.02L7.75 7.02L6.12 8.19L6.12 7",
  "7": "M7.40 12.90L6.10 12.90L9.08 7L9.08 6.95L5.62 6.95L5.62 5.90L10.38 5.90L10.38 6.98",
  "30": "M5.11 12.66Q4.45 12.66 3.93 12.43Q3.41 12.20 3.11 11.79Q2.82 11.38 2.80 10.85L3.94 10.85Q3.96 11.11 4.12 11.30Q4.27 11.49 4.53 11.60Q4.79 11.70 5.11 11.70Q5.46 11.70 5.72 11.58Q5.98 11.46 6.13 11.25Q6.28 11.03 6.28 10.75Q6.28 10.46 6.13 10.24Q5.97 10.02 5.69 9.90Q5.40 9.77 5 9.77L4.44 9.77L4.44 8.89L5 8.89Q5.33 8.89 5.58 8.78Q5.83 8.66 5.97 8.45Q6.11 8.24 6.11 7.97Q6.11 7.70 5.99 7.50Q5.87 7.30 5.65 7.19Q5.43 7.07 5.13 7.07Q4.83 7.07 4.59 7.18Q4.34 7.28 4.19 7.47Q4.03 7.66 4.03 7.94L2.93 7.94Q2.94 7.40 3.24 7Q3.53 6.60 4.03 6.37Q4.52 6.14 5.14 6.14Q5.77 6.14 6.24 6.38Q6.71 6.62 6.96 7.02Q7.22 7.42 7.22 7.90Q7.22 8.43 6.91 8.80Q6.59 9.16 6.08 9.27L6.08 9.32Q6.52 9.38 6.83 9.59Q7.13 9.79 7.29 10.10Q7.45 10.42 7.45 10.81Q7.45 11.34 7.15 11.76Q6.85 12.18 6.32 12.42Q5.80 12.66 5.11 12.66M10.76 12.66Q10 12.66 9.45 12.27Q8.91 11.89 8.62 11.16Q8.33 10.43 8.33 9.40Q8.33 8.37 8.62 7.65Q8.91 6.92 9.45 6.53Q10 6.14 10.76 6.14Q11.53 6.14 12.08 6.53Q12.62 6.92 12.91 7.65Q13.20 8.37 13.20 9.40Q13.20 10.43 12.91 11.16Q12.63 11.89 12.08 12.27Q11.54 12.66 10.76 12.66M10.77 11.70Q11.18 11.70 11.47 11.43Q11.75 11.16 11.90 10.65Q12.06 10.14 12.06 9.40Q12.06 8.67 11.90 8.15Q11.75 7.64 11.47 7.37Q11.18 7.09 10.77 7.09Q10.35 7.09 10.06 7.37Q9.77 7.64 9.62 8.15Q9.47 8.67 9.47 9.40Q9.47 10.14 9.62 10.65Q9.77 11.16 10.06 11.43Q10.35 11.70 10.77 11.70",
};
const LINES = ["M4.6 7h6.8", "M4.6 9.4h6.8", "M4.6 11.8h4.4"];

/** Draws the icon into `parent` and returns it. */
export function pageIcon(parent: HTMLElement, kind: PageKind): SVGSVGElement {
  const doc = parent.ownerDocument;
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `svg-icon praxis-page-icon is-${kind === "lines" ? "lines" : `n${kind}`}`);
  const path = (d: string, attrs: Record<string, string>) => {
    const p = doc.createElementNS(NS, "path");
    p.setAttribute("d", d);
    for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v);
    svg.appendChild(p);
  };
  path(FRAME, { fill: "none", stroke: "currentColor", "stroke-width": "1.2" });
  path(BAND, { fill: "currentColor" });
  if (kind !== "lines") path(NUMBERS[kind], { fill: "currentColor" });
  else for (const d of LINES) path(d, { fill: "none", stroke: "currentColor", "stroke-width": "1.15", "stroke-linecap": "round" });
  parent.appendChild(svg);
  return svg;
}
