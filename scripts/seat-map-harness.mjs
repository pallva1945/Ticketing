import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read = (file) => readFileSync(new URL(`../public/seatmap/${file}`, import.meta.url), 'utf8');
// Execute the shipped iframe logic with in-memory responses and no browser or customer details.
export async function loadMap(season, rows, capacity, gm = 'Test', date = '12/10/2026') {
  const nodes = {};
  const element = () => ({
    children: [],
    style: {},
    dataset: {},
    classList: { add() {},toggle() {} },prepend() {},
    append(...items) {
      this.children.push(...items);
    },
    insertBefore(item,ref) {
      if(this.children.includes(item))this.removeChild(item);
      this.children.splice(ref?this.children.indexOf(ref):this.children.length,0,item);
    },
    removeChild(item) {this.children.splice(this.children.indexOf(item),1)},
    getAttribute(key){return this[key]},
    replaceChildren(...items) {
      this.children = items;
    },
    querySelectorAll: () => [],
    addEventListener() {},
    setAttribute(key,value) {this[key]=value},
    getContext() {},
  });
  const document = {
    documentElement: {},addEventListener() {},body:element(),
    getElementById: (id) => (nodes[id] ??= element()),
    createElement: element,
    querySelector: element,
    querySelectorAll: () => [],
  };
  const fetch = async (url) => ({
    ok: true,
    json: async () =>
      url.endsWith('.json')
        ? JSON.parse(read(url))
        : url.includes('seat-games')
          ? [{ season, gm, date }]
          : url.includes('seat-capacity?season')
            ? [capacity]
            : url.includes('seat-capacity?game')
              ? capacity
              : rows,
  });
  const context = vm.createContext({
    document,
    fetch,
    URLSearchParams, AbortController,setTimeout,clearTimeout,clearInterval,setInterval() {},
    window: { setInterval() {} },
    innerWidth: 1024,
    innerHeight: 780,
    location: { search: `?season=${season}&lang=it` },
    Image: class {},
    ResizeObserver: class {
      observe() {}
    },
  });
  const run = (code) => vm.runInContext(code, context);
  run(read('live.js'));
  run(read('index.html').split('<script>')[1].split('</script>')[0] + '\ndraw=()=>{};');
  await new Promise((resolve) => setImmediate(resolve));
  if (!nodes.title?.textContent) throw new Error(`Map failed: ${nodes.count?.textContent}`);
  return { run, nodes };
}
