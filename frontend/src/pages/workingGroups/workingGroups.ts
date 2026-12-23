// Working Groups (/working-groups): static content, built once.
import { h, icon, writeText } from "../../dom";
import { externalLink, sectionHeader } from "../../ui";

export type Project = { name: string; description: string; link?: string };

export const MICROGRANTS_NEWS_PATH = "/news/microgrants";
export const MICROGRANTS_FORM_URL = "https://forms.gle/dQt16GnvxEzN21pG7";

// Also the home page's Build section.
export const activeProjects: Project[] = [];

const customerSupportProjects: Project[] = [
  {
    name: "Reasoning-Gym",
    description: "A collection of RL environments to test the capabilities of AGI systems.",
    link: "https://github.com/open-thought/reasoning-gym",
  },
  {
    name: "torchao",
    description:
      "PyTorch native quantization library. Development now happens primarily on GitHub and there is a lot of interest in acceleration of MX formats on newer NVIDIA and AMD hardware.",
    link: "https://github.com/pytorch/ao",
  },
  {
    name: "HQQ",
    description:
      "A very fast dynamic quantization algorithm. For quantization related projects on GPU MODE, I suggest you hear what gauge-nernst, mobicham and drisspg have to say on the server.",
    link: "https://mobiusml.github.io/hqq_blog/",
  },
];

const kernelDSLChannels: Project[] = [
  {
    name: "CUTLASS",
    description:
      "NVIDIA's CUDA Templates for Linear Algebra Subroutines. A collection of highly efficient CUDA C++ templates for matrix operations. More recently also including CuteDSL",
    link: "https://github.com/NVIDIA/cutlass",
  },
  {
    name: "ThunderKittens",
    description: "Tile primitives in C++, easy to use, tiny library that doesn't get in your way.",
    link: "https://github.com/HazyResearch/ThunderKittens",
  },
  {
    name: "Triton / Gluon",
    description: "OpenAI's Triton language for writing highly efficient GPU kernels. Gluon is the frontend for Triton.",
    link: "https://github.com/triton-lang/triton",
  },
  { name: "Helion", description: "A domain specific DSL that autotunes everything. Built on top of Triton.", link: "https://github.com/pytorch/helion" },
  { name: "CuTile", description: "NVIDIA's tile abstraction library for writing efficient GPU kernels.", link: "https://github.com/NVIDIA/cutile-python" },
  { name: "TileLang", description: "A domain specific DSL that's super fast.", link: "https://github.com/tile-ai/tilelang" },
];

const pastProjects: Project[] = [
  {
    name: "Project Popcorn",
    description: "Building a superhuman GPU kernel programmer. We are especially looking for contributions in evaluation infrastructure.",
    link: "https://gpu-mode.github.io/popcorn/",
  },
  { name: "Robotics VLA", description: "A group to learn about using Vision Language Action models to do robotics in the real world." },
  {
    name: "Factorio Learning Environment",
    description: "A really hard environment to test the capabilities of the best models.",
    link: "https://github.com/JackHopkins/factorio-learning-environment",
  },
  {
    name: "PPC Course",
    description: "An online course on performance with tons of excellent exercises and a leaderboard!",
    link: "https://ppc-exercises.cs.aalto.fi/course/aalto2025/contest",
  },
  { name: "Teenygrad", description: "A teaching deep learning framework: the bridge from micrograd to tinygrad", link: "https://sitp.ai/" },
  { name: "Triton Puzzles", description: "Puzzles for learning Triton.", link: "https://github.com/srush/Triton-Puzzles" },
  { name: "Triton-viz", description: "A visualization tool for Triton code.", link: "https://github.com/Deep-Learning-Profiling-Tools/triton-viz" },
  { name: "llm.c", description: "A full pretraining loop in raw CUDA. Authors all went on to do great things.", link: "https://github.com/karpathy/llm.c" },
  { name: "Liger", description: "Triton kernels for pretraining. Authors predominantly joined various AGI labs.", link: "https://github.com/linkedin/Liger-Kernel" },
  {
    name: "Ring-Attention",
    description: "Minimal reimplementation of the ring attention algorithm. Initial POC was completed.",
    link: "https://github.com/gpu-mode/ring-attention",
  },
  {
    name: "TCCL",
    description: "Written at the GPU Mode hackathon, collective implementations in Triton. Key ideas are now pushed harder in triton-distributed.",
    link: "https://github.com/cchan/tccl",
  },
];

/** A link as people scan it: host and path, no scheme, "www." or trailing slash. */
export function displayUrl(link: string): string {
  const url = new URL(link);
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  return `${host}${path}`;
}

let domCache: HTMLDivElement | null = null; // cache lifetime: app (built on first visit)

// A compact tile: the whole tile is the link when there is one.
function projectTile(project: Project): HTMLElement {
  const link = project.link;
  const tile = link === undefined ? h("div", "tile group-tile") : externalLink("tile group-tile", "", link);
  const head = h("div", "group-tile-head");
  head.append(h("h3", "list-row-title group-tile-name", project.name));
  if (link !== undefined) head.append(icon("arrowOutward", "icon-16 group-tile-out"));
  const description = h("p", "group-tile-description", project.description);
  // Clamped to three lines; the full text is a hover away.
  description.title = project.description;
  tile.append(head, description);
  if (link !== undefined) tile.append(h("span", "group-tile-url", displayUrl(link)));
  return tile;
}

function section(title: string, description: string | null, projects: Project[]): HTMLElement {
  const root = h("section", "page-section");
  const header = sectionHeader(title, description, []);
  writeText(header.count, String(projects.length));
  const grid = h("div", "tile-grid");
  for (const project of projects) grid.append(projectTile(project));
  root.append(header.root, grid);
  return root;
}

function buildWorkingGroups(): HTMLDivElement {
  const root = h("div", "container");
  const header = h("div", "page-header");
  header.append(
    h("h1", "page-title", "Working Groups"),
    h(
      "p",
      "page-lede",
      "Open-source projects built in the open on GPU MODE channels, welcoming new and experienced contributors alike. You need some agency to be successful at contributing.",
    ),
  );
  const note = h("aside", "note");
  const noteText = h("p", "note-text");
  const micrograntsLink = h("a", "", "GPU MODE Microgrant Program");
  micrograntsLink.href = MICROGRANTS_NEWS_PATH;
  noteText.append(
    h("strong", "", "Start a new working group"),
    " with the ",
    micrograntsLink,
    ": grants starting with $250-$500 in Modal and OpenRouter credits plus mentorship for teams working in public on hard systems problems (especially verification & security, compiler / AI codesign, and hardware simulation & manufacturing). ",
    externalLink("", "Apply here", MICROGRANTS_FORM_URL),
    ".",
  );
  note.append(icon("lightbulb", "icon-20 note-icon"), noteText);
  header.append(note);

  const governance = h("section", "page-section");
  governance.append(
    sectionHeader("Governance", null, []).root,
    h(
      "p",
      "governance-text",
      "Mark Saroufim is BDFL. The main moderators are Alex Zhang, Matej Sirovatka, Emre Guven and Erik Schultheis. The community was originally founded by Andreas Köpf and Mark Saroufim.",
    ),
  );

  root.append(header);
  if (activeProjects.length > 0) root.append(section("Active working groups", null, activeProjects));
  root.append(
    section("Customer support channels", null, customerSupportProjects),
    section("Kernel DSL support channels", "Get help and support for popular kernel development DSLs and libraries.", kernelDSLChannels),
    section("Past working groups", null, pastProjects),
    governance,
  );
  return root;
}

export function renderWorkingGroups(): HTMLElement {
  domCache ??= buildWorkingGroups();
  return domCache;
}
