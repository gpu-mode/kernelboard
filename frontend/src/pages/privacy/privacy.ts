// Privacy (/privacy): the KernelBot privacy policy. Static content, built once.
import { h } from "../../dom";

// A paragraph is text, optionally ending in a link; a list is its items.
type Block = { type: "p"; text: string; link?: { text: string; href: string } } | { type: "ul"; items: string[] };

const sections: { title: string; body: Block[] }[] = [
  {
    title: "Data We Collect",
    body: [
      { type: "p", text: "KernelBot may collect the following information when you interact with it:" },
      {
        type: "ul",
        items: [
          "Discord user ID",
          "Discord username or display name",
          "Discord server ID",
          "competition name or problem ID",
          "selected GPU type or hardware target",
          "submitted source code files",
          "submission metadata, such as timestamps, benchmark results, runtime, score, and leaderboard placement",
          "command arguments or interaction data needed to process a submission",
        ],
      },
      { type: "p", text: "KernelBot does not intentionally collect unrelated private messages or general Discord conversation history." },
    ],
  },
  {
    title: "How We Use Data",
    body: [
      { type: "p", text: "We use this data to:" },
      {
        type: "ul",
        items: [
          "run GPU kernel competitions",
          "evaluate and benchmark submitted code",
          "display competition results and leaderboards",
          "debug, audit, and improve the competition platform",
          "publish competition submissions and results as an open dataset",
        ],
      },
    ],
  },
  {
    title: "Public Release of Submissions",
    body: [
      { type: "p", text: "Submissions to KernelBot competitions may be publicly released." },
      {
        type: "p",
        text: "This includes submitted source code, problem metadata, GPU target information, benchmark results, scores, and related competition metadata.",
      },
      {
        type: "p",
        text: "Public releases may be made through the GPU MODE Hugging Face dataset: ",
        link: { text: "https://huggingface.co/datasets/GPUMODE/kernelbot-data", href: "https://huggingface.co/datasets/GPUMODE/kernelbot-data" },
      },
      {
        type: "p",
        text: "Submissions may be released under an open license, including Creative Commons Attribution 4.0 International, also known as CC BY 4.0, or another open license specified on the dataset page.",
      },
      {
        type: "p",
        text: "Do not submit code, files, secrets, credentials, private data, proprietary code, or confidential information that you do not want to be made public.",
      },
    ],
  },
  {
    title: "Data Sharing",
    body: [
      {
        type: "p",
        text: "We may share or publish competition data publicly as part of open datasets, leaderboard results, research artifacts, benchmark reports, or competition archives.",
      },
      { type: "p", text: "We do not sell personal data." },
      {
        type: "p",
        text: "We do not use submitted message content, code, or files to train machine learning or AI models unless this is separately disclosed for a specific competition or dataset release.",
      },
    ],
  },
  {
    title: "Data Storage",
    body: [
      {
        type: "p",
        text: "Competition data may be stored outside Discord on infrastructure used by GPU MODE or KernelBot, including databases, benchmark systems, logs, object storage, GitHub, Hugging Face, or other services used to operate and publish the competition.",
      },
      {
        type: "p",
        text: "We keep data as long as needed to operate competitions, maintain public datasets, preserve leaderboard history, debug issues, and support reproducibility.",
      },
    ],
  },
  {
    title: "User Choices",
    body: [
      { type: "p", text: "Participation in KernelBot competitions is voluntary." },
      {
        type: "p",
        text: "If you do not want your code or submission metadata to be processed, benchmarked, stored, or publicly released, do not submit it to KernelBot.",
      },
      {
        type: "p",
        text: "If you believe you accidentally submitted private, confidential, or sensitive information, contact us as soon as possible. We may not be able to remove data that has already been publicly released, copied, downloaded, forked, cached, or redistributed by others.",
      },
    ],
  },
  {
    title: "Contact",
    body: [{ type: "p", text: "For questions or removal requests, contact: ", link: { text: "mark@gpumode.com", href: "mailto:mark@gpumode.com" } }],
  },
  {
    title: "Changes",
    body: [
      {
        type: "p",
        text: "We may update this Privacy Policy from time to time. Updated versions will be posted at the same location or otherwise made available through KernelBot documentation, the bot profile, or competition rules.",
      },
    ],
  },
];

let domCache: HTMLDivElement | null = null; // cache lifetime: app (built on first visit)

function buildPrivacy(): HTMLDivElement {
  const root = h("div", "privacy");
  root.append(
    h("h1", "privacy-title", "KernelBot Privacy Policy"),
    h("p", "privacy-updated", "Last updated: June 11, 2026"),
    h("p", "privacy-lede", "KernelBot is a Discord bot used to run competitive GPU kernel programming competitions for GPU MODE."),
    h(
      "p",
      "privacy-lede privacy-lede-last",
      "By using KernelBot or submitting code to a KernelBot competition, you agree that your submission may be collected, processed, benchmarked, displayed, and publicly released as part of the competition.",
    ),
  );
  for (const { title, body } of sections) {
    const section = h("section", "privacy-section");
    section.append(h("h2", "privacy-section-title", title));
    for (const block of body) {
      switch (block.type) {
        case "p": {
          const p = h("p", "privacy-p", block.text);
          if (block.link !== undefined) {
            const a = h("a", "link-hover", block.link.text);
            a.href = block.link.href;
            p.append(a);
          }
          section.append(p);
          break;
        }
        case "ul": {
          const ul = h("ul", "privacy-list");
          for (const item of block.items) ul.append(h("li", "", item));
          section.append(ul);
          break;
        }
      }
    }
    root.append(section);
  }
  return root;
}

export function renderPrivacy(): HTMLElement {
  domCache ??= buildPrivacy();
  return domCache;
}
