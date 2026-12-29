// In-page controls enhance the static HTML; navigation and evidence remain usable without JS.
function updateRank() {
  const day = document.querySelector("#ph-day")?.value;
  const boards = document.querySelectorAll("[data-board]");
  if (!day || !boards.length) return;
  const category = document.querySelector("#ph-category").value;
  const aiOnly = document.querySelector("#ph-ai").checked;
  let count = 0;
  for (const board of boards) {
    board.hidden = board.dataset.board !== day;
    if (board.hidden) continue;
    for (const entry of board.querySelectorAll("[data-product]")) {
      entry.hidden = (aiOnly && entry.dataset.ai !== "true") || (category !== "" && !JSON.parse(entry.dataset.tags).includes(category));
      if (!entry.hidden) count++;
    }
    const ranking = board.querySelector(".ph-ranking");
    if (ranking) ranking.hidden = count === 0;
    document.querySelector("[data-rank-empty]").hidden = !ranking || count > 0;
  }
  document.querySelector("[data-rank-result]").textContent = `显示 ${count} 款收录产品`;
}

function updateCommunity() {
  const source = document.querySelector("#ph-source")?.value;
  if (source === undefined) return;
  const topic = document.querySelector("#ph-topic").value;
  let count = 0;
  for (const entry of document.querySelectorAll("[data-discussion]")) {
    entry.hidden = (source !== "" && entry.dataset.discussion !== source) || (topic !== "" && entry.dataset.topic !== topic);
    if (!entry.hidden) count++;
  }
  document.querySelector("[data-community-result]").textContent = `显示 ${count} 条编辑选题`;
  document.querySelector("[data-community-empty]").hidden = count > 0;
}

function revealLinkedCluster() {
  const id = location.hash.slice(1);
  if (!id) return;
  const target = document.getElementById(id);
  if (target instanceof HTMLDetailsElement) {
    target.open = true;
    target.scrollIntoView({ block: "start" });
  }
}

document.querySelectorAll("[data-controls], [data-rank-result], [data-community-result]").forEach((element) => { element.hidden = false; });
document.querySelectorAll("#ph-day, #ph-category, #ph-ai").forEach((element) => element.addEventListener("change", updateRank));
document.querySelectorAll("#ph-source, #ph-topic").forEach((element) => element.addEventListener("change", updateCommunity));
window.addEventListener("hashchange", revealLinkedCluster);
window.addEventListener("pageshow", () => { updateRank(); updateCommunity(); });
revealLinkedCluster();
