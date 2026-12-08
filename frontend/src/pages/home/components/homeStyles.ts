// Tiles flow into as many ~300px columns as fit, down to one on phones.
export const tileGridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))",
  gap: 2,
};
