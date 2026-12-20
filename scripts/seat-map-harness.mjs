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
    classList: { add() {} },
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren() {
      this.children = [];
    },
    querySelectorAll: () => [],
    addEventListener() {},
    setAttribute() {},
    getContext() {},
  });
  const document = {
    documentElement: {},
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
    URLSearchParams,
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
  run(read('index.html').split('<script>')[1].split('</script>')[0] + '\ndraw=()=>{};');
  await new Promise((resolve) => setImmediate(resolve));
  if (!nodes.title?.textContent) throw new Error(`Map failed: ${nodes.count?.textContent}`);
  return { run, nodes };
}
