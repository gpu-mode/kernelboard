// The hand-maintained events on /lectures (/events). Edit these lists to add or remove events;
// see "Hackathons Maintenance" in CLAUDE.md. Dates are "YYYY-MM-DD", meaning local days: an
// event stays listed through its last day, and past ones hide themselves (no cleanup needed).

export type InPersonEvent = {
  title: string;
  date: string;
  location: string;
  lumaUrl: string;
  description?: string;
};

export type Competition = {
  title: string;
  startDate: string;
  endDate?: string; // omitted: open-ended ("Open now")
  location: string;
  lumaUrl: string;
  description?: string;
  // The id of its leaderboards' competition in pages/competitions/groups.ts, when it has
  // some: the home page's "Recently" then lists it once, as those leaderboards closing.
  competition?: string;
};

export const inPersonEvents: InPersonEvent[] = [
  {
    title: "GPU MODE x Diffusion Meetup",
    date: "2026-03-11",
    location: "San Francisco, California",
    lumaUrl: "https://luma.com/gpumodexdiffusion",
  },
  {
    title: "PyTorch Helion Hackathon",
    date: "2026-03-14",
    location: "San Francisco, CA",
    lumaUrl: "https://cerebralvalley.ai/e/helion-hackathon",
  },
  {
    title: "SemiAnalysis x FluidStack Hackathon",
    date: "2026-03-15",
    location: "San Jose, CA",
    lumaUrl: "https://luma.com/SAxFSHack",
  },
  {
    title: "NVFP4 Award Ceremony at GTC",
    date: "2026-03-16",
    location: "San Jose, CA",
    lumaUrl: "https://register.nvidia.com/flow/nvidia/gtc26/spersvpSE8203731245",
  },
  {
    title: "GPU MODE IRL Hackathon - PyTorch Conference Europe",
    date: "2026-04-09",
    location: "Paris, France",
    lumaUrl: "https://luma.com/gpu-mode-paris-2026",
  },
];

export const kernelCompetitions: Competition[] = [
  {
    title: "One Layer Deeper",
    startDate: "2026-07-16",
    endDate: "2026-08-30",
    location: "Online",
    lumaUrl: "https://onelayerdeeper.ai/",
  },
  {
    title: "Linear Algebra Kernels For The Age Of Research",
    startDate: "2026-06-12",
    endDate: "2026-07-30",
    location: "Online",
    lumaUrl: "/news/linear-algebra-kernels-age-of-research",
    description: "Open competition on classical linear algebra kernels, starting with QR and eigh on B200.",
    competition: "linear-algebra",
  },
  {
    title: "The $1.1M AMD x GPU MODE - E2E Model Speedrun",
    startDate: "2026-03-06",
    endDate: "2026-03-30",
    location: "Online",
    lumaUrl: "https://luma.com/cqq4mojz",
  },
  {
    title: "Blackwell NVFP4 Kernel Hackathon",
    startDate: "2025-11-03",
    endDate: "2026-02-20",
    location: "Online",
    lumaUrl: "https://lu.ma/9n27uem4",
    description: "Build fast NVFP4 kernels for Blackwell GPUs.",
    competition: "nvidia-nvfp4",
  },
];
