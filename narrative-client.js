/* V3 reuses the visual skins, shared memory dialog and export controls. */
(() => {
  const KEY = "edimage-narrative-v3";
  let story = null;
  let busy = false;
  let pending = null;
  const notice = document.getElementById("narrativeNotice");
  const resume = document.getElementById("resumeNarrative");
  const css = document.createElement("style");
  css.textContent = `.narrative-modes{border:0;padding:0;margin:20px 0;display:flex;gap:24px;justify-content:center;color:var(--text)}.narrative-modes label{display:flex;align-items:center;gap:8px;cursor:pointer}.narrative-modes input{accent-color:var(--accent)}#narrativeNotice{min-height:24px;max-width:760px;margin:14px auto;line-height:1.6}#v3Error{line-height:1.7;color:inherit}#v3Input{width:100%;box-sizing:border-box;min-height:110px;background:transparent;color:inherit;border:1px solid currentColor;border-radius:6px;padding:14px;font:inherit;resize:vertical}.v3-controls{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}.story-text p{white-space:pre-wrap}.narrative-modes:disabled{opacity:.6}#v3Adjust{width:100%;padding:12px;font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:6px}.screen[data-screen="draw"]{display:none!important}`;
  document.head.append(css);
  const panel = document.querySelector(".story-panel");
  const errorBox = document.createElement("div");
  errorBox.id = "v3Error"; errorBox.setAttribute("role", "status");
  errorBox.setAttribute("aria-live", "polite");
  panel.append(errorBox);
  const retry = document.createElement("button");
  retry.className = "ghost-btn hidden"; retry.textContent = "重试";
  panel.append(retry);
  const replaceControl = (id, callback) => {
    const old = document.getElementById(id);
    const fresh = old.cloneNode(true);
    old.replaceWith(fresh); fresh.addEventListener("click", callback);
    return fresh;
  };
  const finish = replaceControl("finishEarlyBtn", () => request({ action: "advance", token: story.token, end: true }));
  const undo = replaceControl("undoBtn", () => request({ action: "undo", token: story.token }));
  retry.addEventListener("click", () => pending && request(pending));

  async function request(body) {
    if (busy) return;
    busy = true; pending = body;
    errorBox.textContent = ""; notice.textContent = ""; retry.classList.add("hidden");
    startBtn.disabled = true;
    startBtn.textContent = "显影中";
    lock(true);
    try {
      const response = await fetch("/api/narrative", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(200000)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "生成未完成，请重试。");
      story = data;
      try { localStorage.setItem(KEY, JSON.stringify(story)); } catch { notice.textContent = "设备存储不可用，请在离开前导出作品。"; }
      pending = null;
      render();
    } catch (error) {
      const message = error.name === "TimeoutError" ? "生成等待超时，进度没有推进，请重试。" : error.message;
      notice.textContent = message;
      errorBox.textContent = message;
      retry.classList.remove("hidden");
    } finally {
      busy = false; lock(false);
      startBtn.textContent = "进入"; startBtn.disabled = ideaInput.value.trim().length < 2;
    }
  }
  function lock(value) {
    document.querySelectorAll('.narrative-modes, [data-screen="story"] button, [data-screen="story"] textarea, [data-screen="story"] input').forEach((node) => { node.disabled = value; });
    if (!value && story) {
      undo.disabled = !story.undoRemaining || story.scenes.length < 2 || Boolean(story.final);
      document.querySelectorAll('[data-requires-input]').forEach((button) => { button.disabled = !document.getElementById("v3Input")?.value.trim(); });
    }
  }
  function render() {
    resume.classList.remove("hidden");
    if (story.final) {
      resultTitle.textContent = story.final.title;
      resultLede.textContent = "";
      finalBody.innerHTML = textToParagraphs(story.final.body);
      pathSummary.textContent = story.path.join(" → ");
      if (typeof story.totalStoryCompletions === "number") {
        state.totalStoryCompletions = story.totalStoryCompletions;
        renderPathCounter();
      }
      showScreen("result"); return;
    }
    chapterMark.textContent = `CHAPTER ${String(story.scenes.length).padStart(2, "0")}`;
    styleMark.textContent = story.mode === "echo" ? "回声" : "入梦";
    storyText.innerHTML = story.scenes.map((text) => `<p>${escapeHtml(text)}</p>`).join("");
    choicesEl.replaceChildren();
    for (const choice of story.scene.choices) {
      const button = document.createElement("button");
      button.className = "choice-btn"; button.textContent = choice.label;
      button.addEventListener("click", () => request({ action: "advance", token: story.token, choiceId: choice.id }));
      choicesEl.append(button);
    }
    customPath.classList.remove("hidden");
    customPath.replaceChildren();
    const controls = document.createElement("div"); controls.className = "v3-controls";
    const command = (label, body) => {
      const button = document.createElement("button"); button.className = "ghost-btn";
      button.textContent = label; button.addEventListener("click", () => request(body()));
      controls.append(button);
    };
    if (story.scene.status === "ending") {
      command("整理成篇", () => ({ action: "finalize", token: story.token }));
    } else {
      if (story.scene.status === "reading" || story.scene.customAllowed) {
        const input = document.createElement("textarea"); input.id = "v3Input";
        input.maxLength = 2000;
        input.setAttribute("aria-label", story.mode === "echo" ? "你的回复" : "你的行动");
        input.placeholder = story.mode === "echo" ? "写下你的回复……" : "此刻，你想做什么？";
        customPath.append(input);
        command(story.mode === "echo" ? "发送" : "写入这条路", () => ({ action: "advance", token: story.token, input: input.value.trim() }));
        const send = controls.lastChild;
        send.disabled = true;
        input.addEventListener("input", () => { send.disabled = !input.value.trim(); });
        send.dataset.requiresInput = "true";
      }
      if (story.scene.status === "reading") command(story.mode === "echo" ? "等待下一条消息" : "继续阅读", () => ({ action: "advance", token: story.token }));
    }
    customPath.append(controls);
    finish.hidden = story.scene.status === "ending";
    undoCount.textContent = `回望 ${story.undoRemaining}`;
    undo.disabled = !story.undoRemaining || story.scenes.length < 2;
    pathList.innerHTML = story.path.map((text) => `<li>${escapeHtml(text)}</li>`).join("");
    if (story.scenes.length === 1) {
      const adjust = document.createElement("input"); adjust.id = "v3Adjust";
      adjust.placeholder = "调整开场……"; adjust.setAttribute("aria-label", "调整开场的方向");
      const button = document.createElement("button"); button.className = "ghost-btn"; button.textContent = "重新显影";
      button.addEventListener("click", () => {
        if (!adjust.value.trim()) return;
        if (!state.access?.grant) { openAccessModal(); return; }
        request({ action: "start", grant: state.access?.grant, mode: story.mode, idea: `${state.idea || ideaInput.value}\n补充要求：${adjust.value.trim()}`, nonce: crypto.randomUUID() });
      });
      customPath.append(adjust, button);
    }
    showScreen("story");
  }
  beginIdeaFlow = async (idea) => {
    state.idea = idea;
    if (!state.access?.grant) { openAccessModal(); return; }
    await request({ action: "start", idea, mode: document.querySelector('[name="narrativeMode"]:checked').value, grant: state.access.grant, nonce: crypto.randomUUID() });
  };
  storyMarkdown = () => story?.final ? `# ${story.final.title}\n\n${story.final.body}\n` : story?.scenes.join("\n\n") || "";
  resume.addEventListener("click", () => { if (story) render(); });
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved?.version === "3.0.0" && saved.token) { story = saved; resume.classList.remove("hidden"); }
  } catch { /* Invalid local drafts never block the entry screen. */ }
  fetch("/api/health").then((res) => res.json()).then((health) => {
    if (health.ai?.configured === false) notice.textContent = "故事引擎正在等待接通，请稍后再来。";
  }).catch(() => { notice.textContent = "暂时无法连接故事引擎，请重试。"; });
})();
