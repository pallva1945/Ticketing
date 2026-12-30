import type { HeatMap } from './ticketingHeatMap';

type Point = HeatMap['points'][number];
const occupancy = ['#edf1f4','#b3e4db','#50c7b5','#078a9b','#102554'];
const income = ['#f0eef0','#ffdc69','#f79225','#bb3464','#421350'];

// The same stops drive the legend and the pixels. Give the high-occupancy
// range more contrast so differences between the busiest blocks stay visible.
function scale(revenue: boolean, advance: boolean) {
  const colors = advance ? advancePalette : revenue ? income : occupancy;
  const stops = revenue || advance ? [0,.25,.5,.75,1] : [0,.35,.60,.80,1];
  const rgb = colors.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
  const gradient = colors.map((c,i) => `${c} ${100*stops[i]}%`).join(',');
  const lookup = Array.from({length: 256}, (_,i) => {
    const t = i/255;
    const low = Math.max(0, stops.findIndex(stop => stop >= t)-1);
    const f = (t-stops[low])/(stops[low+1]-stops[low]);
    return rgb[low].map((v,j) => v + f*(rgb[low+1][j]-v));
  });
  return {gradient, lookup};
}

// At print size this is about 360 dpi. Only the continuous colour field is
// rasterized; the court, blocked seats, tables and type remain vector elements.
const resolution = .24;
const width = Math.round(5230*resolution), height = Math.round(4760*resolution);
const radius = Math.ceil(3*44*resolution);
const kernel = Array.from({length: radius*2+1}, (_,i) =>
  Math.exp(-.5*((i-radius)/(44*resolution))**2));

// A narrower, soft-edged seat footprint joins neighbouring seats into a block
// without colouring the aisles. This approximates a blurred 34-unit seat disc.
const edgeRadius = Math.ceil(45*resolution);
const footprint = Array.from({length: 2*edgeRadius+1}, (_,y) =>
  Array.from({length: 2*edgeRadius+1}, (_,x) => {
    const distance = Math.hypot(x-edgeRadius,y-edgeRadius)/resolution;
    return .62*Math.exp(-.5*(distance/15.5)**2);
  }));

export const advancePalette = ['#F6D6EF','#F2BAE6','#DD83C9','#A3488F','#691C65'];
export function heatCloud(points: Point[], revenue: boolean, cap: number, advance=false) {
  const {gradient,lookup} = scale(revenue,advance);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Heat map canvas unavailable');
  const image = ctx.createImageData(width,height);
  const groups = new Map<string,Point[]>();
  for (const p of points) {
    if (!p.available || (advance && !p.advanceTickets)) continue;
    if (!groups.has(p.zone)) groups.set(p.zone,[]);
    groups.get(p.zone)!.push(p);
  }
  const weights = new Float32Array(width*height);
  const sums = new Float32Array(width*height);
  const coverage = new Float32Array(width*height);
  for (const group of groups.values()) {
    weights.fill(0);
    sums.fill(0);
    coverage.fill(0);
    for (const p of group) {
      const x = Math.round((p.x-1810)*resolution), y = Math.round((p.y-820)*resolution);
      const value = advance ? Math.min(1,p.advanceDays/p.advanceTickets/cap) : revenue ? (cap > 0 ? Math.min(1,Math.max(0,p.revenue/cap)) : 0) : p.filled/p.available;
      // Normalize by nearby sellable seats, not by area: edges aren't vacancies.
      for (let j=Math.max(-radius,-y); j<=Math.min(radius,height-1-y); j++) {
        const offset = (y+j)*width+x;
        const vertical = kernel[j+radius];
        for (let i=Math.max(-radius,-x); i<=Math.min(radius,width-1-x); i++) {
          const weight = vertical*kernel[i+radius]*(advance?p.advanceTickets:1);
          weights[offset+i] += weight;
          sums[offset+i] += weight*value;
        }
        if (Math.abs(j)>edgeRadius) continue;
        const line = footprint[j+edgeRadius];
        for (let i=Math.max(-edgeRadius,-x); i<=Math.min(edgeRadius,width-1-x); i++) {
          coverage[offset+i] += line[i+edgeRadius];
        }
      }
    }
    for (let i=0;i<coverage.length;i++) {
      if (coverage[i]<=.25) continue;
      const alpha = Math.min(255,(coverage[i]-.25)*9*255);
      if (alpha <= image.data[4*i+3]) continue;
      const mean = Math.min(1,sums[i]/weights[i]);
      const color = lookup[Math.round(255*(revenue ? Math.sqrt(mean) : mean))];
      image.data.set(color,4*i);
      image.data[4*i+3] = alpha;
    }
  }
  ctx.putImageData(image,0,0);
  const layer = `<image x="1810" y="820" width="5230" height="4760" href="${canvas.toDataURL('image/png')}"/>`;
  return {gradient,layer};
}
