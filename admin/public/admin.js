(function () {
  'use strict';

  // Theme: light by default, remembered locally.
  const savedTheme = localStorage.getItem('lastpage-admin-theme') || 'light';
  document.documentElement.dataset.theme = savedTheme;
  const themeBtns = Array.from(document.querySelectorAll('.theme-toggle'));
  function syncThemeLabels(theme) {
    themeBtns.forEach(b => {
      const label = b.querySelector('span');
      if (label) label.textContent = theme === 'light' ? 'Dark mode' : 'Light mode';
    });
  }
  syncThemeLabels(savedTheme);
  themeBtns.forEach(b => b.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('lastpage-admin-theme', next);
    syncThemeLabels(next);
  }));


  // ------------------------------------------------------------------
  // API helper
  // ------------------------------------------------------------------
  async function api(path, opts) {
    opts = opts || {};
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(data.error || ('Request failed: ' + res.status));
    return data;
  }

  function toast(msg, type) {
    const el = document.getElementById('toast') || (function () {
      const t = document.createElement('div');
      t.id = 'toast';
      document.body.appendChild(t);
      return t;
    })();
    el.textContent = msg;
    el.className = 'show' + (type ? ' ' + type : '');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.className = ''; }, 3200);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  // ------------------------------------------------------------------
  // Auth
  // ------------------------------------------------------------------
  const loginScreen = document.getElementById('loginScreen');
  const app = document.getElementById('app');

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const userEl = document.getElementById('loginUsername');
    const username = userEl ? userEl.value.trim() : '';
    const pw = document.getElementById('loginPassword').value;
    const err = document.getElementById('loginError');
    err.textContent = '';
    try {
      await api('/api/login', { method: 'POST', body: { username, password: pw } });
      loginScreen.classList.add('hidden');
      app.classList.remove('hidden');
      router();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });

  document.querySelectorAll('.logout-btn').forEach(btn => btn.addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    location.reload();
  }));

  async function checkAuth() {
    const s = await api('/api/session');
    if (s.loggedIn) {
      loginScreen.classList.add('hidden');
      app.classList.remove('hidden');
      router();
    } else {
      loginScreen.classList.remove('hidden');
      app.classList.add('hidden');
    }
  }

  // ------------------------------------------------------------------
  // Router
  // ------------------------------------------------------------------
  const main = document.getElementById('main');
  const TYPE_LABELS = { essay: 'Essay', blog: 'Blog', review: 'Review', note: 'Note', verse: 'Verse' };

  const routes = {
    dashboard: renderDashboard,
    posts: renderPosts,
    editor: renderEditor,
    pages: renderPages,
    pageEditor: renderPageEditor,
    media: renderMedia,
    git: renderGit,
  };

  function router() {
    window.scrollTo(0, 0);
    const hash = location.hash.replace(/^#\//, '');
    const parts = hash.split('/').filter(Boolean);
    let name = parts[0] || 'dashboard';

    document.querySelectorAll('.sidebar-nav a').forEach(a => {
      a.classList.toggle('active', a.dataset.route === name);
    });

    if (name === 'editor') return renderEditor(parts[1], parts[2]); // new|edit, type/slug
    if (name === 'page-editor') return renderPageEditor(parts[1]);  // new|slug
    (routes[name] || renderDashboard)();
  }
  window.addEventListener('hashchange', router);

  // ------------------------------------------------------------------
  // Dashboard
  // ------------------------------------------------------------------
  async function renderDashboard() {
    main.innerHTML = '<div class="page-title">Dashboard</div><div class="page-sub">Loading…</div>';
    const d = await api('/api/dashboard');
    main.innerHTML = `
      <div class="page-title">Dashboard</div>
      <div class="page-sub">Overview of your content and repository.</div>
      <div class="stat-grid">
        <div class="stat-card"><div class="stat-num">${d.total}</div><div class="stat-label">Total posts</div></div>
        <div class="stat-card"><div class="stat-num">${d.published}</div><div class="stat-label">Published</div></div>
        <div class="stat-card"><div class="stat-num">${d.drafts}</div><div class="stat-label">Drafts</div></div>
        <div class="stat-card"><div class="stat-num">${d.dirtyFiles}</div><div class="stat-label">Uncommitted files</div></div>
      </div>
      <div class="panel">
        <div class="panel-title">By type</div>
        <div class="stat-grid">
          ${Object.entries(d.byType).map(([t, n]) => `<div class="stat-card"><div class="stat-num">${n}</div><div class="stat-label">${TYPE_LABELS[t] || t}</div></div>`).join('')}
        </div>
      </div>
      <div class="panel">
        <div class="panel-title">Recent Git activity</div>
        ${d.recentGitLog.length ? d.recentGitLog.map(l => `
          <div class="git-log-item">
            <span class="git-log-hash">${esc(l.hash)}</span>
            <div class="git-log-msg">${esc(l.message)}</div>
            <div class="git-log-meta">${esc(l.author)} · ${esc(l.when)}</div>
          </div>`).join('') : '<div class="small-note">No git history found.</div>'}
      </div>
      <div class="dashboard-actions">
        <a href="#/editor/new/essay">New Essay →</a>
        <a href="#/editor/new/blog">New Post →</a>
        <a href="#/editor/new/review">New Review →</a>
        <a href="#/editor/new/note">New Note →</a>
        <a href="#/editor/new/verse">New Verse →</a>
      </div>
    `;
  }

  // ------------------------------------------------------------------
  // Posts list
  // ------------------------------------------------------------------
  async function renderPosts() {
    main.innerHTML = '<div class="page-title">Posts</div><div class="page-sub">Loading…</div>';
    const cfg = await api('/api/config');
    let state = { type: '', status: '', q: '' };

    async function load() {
      const qs = new URLSearchParams();
      if (state.type) qs.set('type', state.type);
      if (state.status) qs.set('status', state.status);
      if (state.q) qs.set('q', state.q);
      const posts = await api('/api/posts?' + qs.toString());
      document.getElementById('postsTableBody').innerHTML = posts.length ? posts.map(p => `
        <tr>
          <td><span class="type-chip">${TYPE_LABELS[p.typeId]}</span></td>
          <td class="c-title"><a class="row-title" href="#/editor/edit/${p.typeId}/${p.slug}">${esc(p.title)}</a></td>
          <td>${esc(p.category) || '—'}</td>
          <td>${esc(p.date) || '—'}</td>
          <td><span class="pill ${p.scheduled ? 'pill-scheduled' : (p.published ? 'pill-published' : 'pill-draft')}">${p.scheduled ? 'Scheduled' : (p.published ? 'Published' : 'Draft')}</span></td>
          <td class="row-actions">
            <select class="type-changer-select" data-type-for="${p.typeId}/${p.slug}" title="Change type">
              ${cfg.contentTypes.map(t => `<option value="${t.id}" ${t.id === p.typeId ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
            <a class="btn btn-sm" href="#/editor/edit/${p.typeId}/${p.slug}">Edit</a>
            <button class="btn btn-sm btn-danger" data-del="${p.typeId}/${p.slug}">Delete</button>
          </td>
        </tr>
      `).join('') : '<tr><td colspan="6" class="small-note" style="padding:20px 10px;">No posts match.</td></tr>';

      document.getElementById('postsTableBody').querySelectorAll('.type-changer-select').forEach(sel => {
        sel.addEventListener('change', async () => {
          const [currType, slug] = sel.dataset.typeFor.split('/');
          const newType = sel.value;
          if (newType === currType) return;
          try {
            await api(`/api/posts/${currType}/${slug}`, { method: 'PUT', body: { newType } });
            toast(`Moved to ${TYPE_LABELS[newType] || newType}`, 'success');
            load();
          } catch (err) {
            toast(err.message, 'error');
            sel.value = currType;
          }
        });
      });

      document.getElementById('postsTableBody').querySelectorAll('[data-del]').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this post permanently?')) return;
          const [t, s] = btn.dataset.del.split('/');
          await api(`/api/posts/${t}/${s}`, { method: 'DELETE' });
          toast('Post deleted', 'success');
          load();
        });
      });
    }

    main.innerHTML = `
      <div class="page-title">Posts</div>
      <div class="page-sub">Create, edit, and manage everything you've published.</div>
      <div class="toolbar">
        <select id="fType">
          <option value="">All types</option>
          ${cfg.contentTypes.map(t => `<option value="${t.id}">${t.plural}</option>`).join('')}
        </select>
        <select id="fStatus">
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="scheduled">Scheduled</option>
          <option value="draft">Draft</option>
        </select>
        <input type="text" id="fSearch" placeholder="Search title…">
        <div style="flex:1;"></div>
        <a href="#/editor/new/essay" class="btn btn-primary">+ New Post</a>
      </div>
      <table class="post-table">
        <thead><tr><th>Type</th><th>Title</th><th>Category</th><th>Date</th><th>Status</th><th></th></tr></thead>
        <tbody id="postsTableBody"></tbody>
      </table>
    `;
    document.getElementById('fType').addEventListener('change', e => { state.type = e.target.value; load(); });
    document.getElementById('fStatus').addEventListener('change', e => { state.status = e.target.value; load(); });
    document.getElementById('fSearch').addEventListener('input', e => { state.q = e.target.value; load(); });
    load();
  }

  // ------------------------------------------------------------------
  // Post editor (Essay / Blog / Review / Note / Verse)
  // ------------------------------------------------------------------
  async function renderEditor(mode, typeAndSlug) {
    // typeAndSlug is "type" for new, or "type/slug" for edit — router passes parts[1]/parts[2]
    let type = typeAndSlug;
    let slug = null;
    if (mode === 'edit') {
      const parts = location.hash.split('/');
      type = parts[3]; slug = parts[4];
    }
    const isNew = mode === 'new';
    const cfg = await api('/api/config');

    let post = { data: { type: TYPE_LABELS[type], published: true, publishStatus: 'published', date: new Date().toISOString().slice(0, 10), tags: [] }, body: '' };
    if (!isNew) post = await api(`/api/posts/${type}/${slug}`);

    const isVerse = type === 'verse';
    const isNote = type === 'note';
    const isReview = type === 'review';
    const tags = post.data.tags || [];

    main.innerHTML = `
      <div class="page-title">${isNew ? 'New' : 'Edit'} ${TYPE_LABELS[type]}</div>
      <div class="page-sub">${isNote ? 'Notes have no title — just write the fragment.' : 'Fill in the details, write in Markdown, and preview before saving.'}</div>
      <div class="editor-grid">
        <div class="editor-main">
          ${isNote ? '' : `<input type="text" id="eTitle" class="editor-title-input" placeholder="Title" value="${esc(post.data.title || '')}">`}
          ${isNote ? '' : `<input type="text" id="eSubtitle" placeholder="Subtitle (optional)" value="${esc(post.data.subtitle || '')}">`}

          ${isVerse ? `
          <div class="panel" style="margin:14px 0;">
            <label>Verse format</label>
            <select id="eVerseFormat" style="width:100%;">
              <option value="poetry" ${(post.data.format || 'poetry') === 'poetry' ? 'selected' : ''}>Poetry</option>
              <option value="story" ${post.data.format === 'story' ? 'selected' : ''}>Story</option>
            </select>
            <div class="small-note" style="margin-top:7px;">
              Poetry preserves line breaks and centres the text. Story uses normal left-aligned prose.
            </div>
          </div>` : ''}

          <div class="editor-tabs">
            <div class="editor-tab active" data-tab="write">Write</div>
            <div class="editor-tab" data-tab="preview">Preview</div>
          </div>
          <div id="tabWrite">
            <textarea id="eBody" class="markdown-textarea" placeholder="${isVerse ? 'Write your verse. Blank lines separate stanzas.' : 'Write in Markdown…'}">${esc(post.body || '')}</textarea>
          </div>
          <div id="tabPreview" class="hidden">
            <div id="mdPreview" class="md-preview"></div>
          </div>
        </div>

        <div class="editor-sidebar">
          <div class="panel">
            <label for="eTypeSelect">Post type</label>
            <select id="eTypeSelect" style="width:100%;">
              ${cfg.contentTypes.map(t => `<option value="${t.id}" ${t.id === type ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
            <div class="small-note" style="margin-top:5px;">Change type to move between Essay, Blog, Review, Note, Verse.</div>
          </div>

          <div class="panel">
            <label>Status</label>
            <select id="ePublishStatus" style="width:100%;">
              <option value="draft" ${post.data.publishStatus === 'draft' || (post.data.published === false && post.data.publishStatus !== 'scheduled') ? 'selected' : ''}>Draft</option>
              <option value="published" ${post.data.publishStatus === 'published' || (!post.data.publishStatus && post.data.published !== false) ? 'selected' : ''}>Publish now</option>
              <option value="scheduled" ${post.data.publishStatus === 'scheduled' ? 'selected' : ''}>Schedule</option>
            </select>
            <div style="margin-top:12px;">
              <label id="eDateLabel">Date</label>
              <input type="date" id="eDate" value="${esc(post.data.scheduledDate || post.data.date || new Date().toISOString().slice(0,10))}" style="width:100%;">
              <div id="eScheduleNote" class="small-note" style="margin-top:6px;">Scheduled posts publish automatically at 10:00 AM IST on the selected date.</div>
              <button type="button" class="btn btn-sm" id="eScheduleTomorrow" style="margin-top:6px;width:100%;">⏰ Schedule tomorrow at 10:00 AM</button>
            </div>
          </div>

          ${isNote ? '' : `
          <div class="panel">
            <label>Category</label>
            <select id="eCategory" style="width:100%;">
              <option value="">—</option>
              ${cfg.categories.map(c => `<option value="${c}" ${post.data.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
            <div style="margin-top:12px;">
              <label>Cover image</label>
              <input type="text" id="eCover" placeholder="https://… or upload a photo below" value="${esc(post.data.cover || '')}" style="width:100%;">
              <div style="display:flex;gap:8px;margin-top:8px;">
                <label for="eCoverFile" class="btn btn-sm" id="eCoverUploadBtn">Upload photo…</label>
                <span id="eCoverUploadStatus" class="small-note"></span>
              </div>
              <input type="file" id="eCoverFile" accept="image/*" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;">
              <img id="coverPreview" class="cover-preview ${post.data.cover ? '' : 'hidden'}" src="${esc(post.data.cover || '')}">
            </div>
          </div>`}

          ${isReview ? `
          <div class="panel">
            <label>Review type</label>
            <select id="eReviewType" style="width:100%;">
              ${cfg.reviewTypes.map(r => `<option value="${r}" ${post.data.reviewType === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
            <div style="margin-top:12px;">
              <label>Rating (out of 10)</label>
              <input type="number" id="eRating" min="0" max="10" step="0.5" value="${post.data.rating != null ? post.data.rating : ''}" style="width:100%;">
            </div>
          </div>` : ''}

          <div class="panel" id="aiPanel">
            <div class="panel-title">AI Writing Assistant</div>
            <div class="small-note" style="margin-bottom:10px;">Select any combination of tools to run together on your draft.</div>
            <div class="ai-actions">
              <label class="ai-option">
                <input type="checkbox" class="ai-tool-checkbox" value="grammar" checked>
                <span><b>📝 Grammar &amp; Polish Only</b><small>Keeps your sentences &amp; words intact; subtle grammar/coherence check, 100% AI-free.</small></span>
              </label>
              <label class="ai-option">
                <input type="checkbox" class="ai-tool-checkbox" value="headings" checked>
                <span><b>📑 Headings, Subheadings &amp; Formatting</b><small>Adds thematic ## headings (no heading on first paragraph) &amp; cleans markdown.</small></span>
              </label>
              <label class="ai-option">
                <input type="checkbox" class="ai-tool-checkbox" value="factcheck" checked>
                <span><b>🔍 Fact Check</b><small>Checks dates, names &amp; claims with Green / Yellow / Red results below.</small></span>
              </label>
              <label class="ai-option">
                <input type="checkbox" class="ai-tool-checkbox" value="tags_preview" checked>
                <span><b>🏷️ Generate Tags &amp; Preview</b><small>Extracts 4–6 relevant tags and a 1–2 sentence summary for card previews.</small></span>
              </label>
            </div>
            <button type="button" class="btn btn-primary ai-run-btn" id="aiRunBtn" style="width:100%;margin-top:10px;">Run Selected AI Tools</button>
            <div id="aiResult" class="ai-result hidden" style="margin-top:12px;"></div>
          </div>

          <div class="panel">
            <label>Tags</label>
            <input type="text" id="eTagInput" placeholder="Type a tag and press Enter">
            <div class="tag-input-list" id="eTagList"></div>
          </div>

          ${isVerse || isNote ? '' : `
          <div class="panel">
            <label>Preview text (used in row previews; auto-generated if empty)</label>
            <textarea id="ePreviewText" rows="3" style="width:100%;">${esc(post.data.preview || '')}</textarea>
          </div>`}

          <div class="editor-save-row">
            ${isNew ? '' : `<button class="btn btn-danger" id="eDelete">Delete</button>`}
            <button class="btn btn-primary" id="eSave">${isNew ? 'Create' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    `;

    // Write / Preview tabs
    document.querySelectorAll('.editor-tab').forEach(tabEl => {
      tabEl.addEventListener('click', async () => {
        document.querySelectorAll('.editor-tab').forEach(t => t.classList.remove('active'));
        tabEl.classList.add('active');
        const isPreview = tabEl.dataset.tab === 'preview';
        document.getElementById('tabWrite').classList.toggle('hidden', isPreview);
        document.getElementById('tabPreview').classList.toggle('hidden', !isPreview);
        if (isPreview) {
          const mode = isVerse ? ((document.getElementById('eVerseFormat') || {}).value === 'story' ? 'verse-story' : 'verse') : undefined;
          try {
            const r = await api('/api/render', { method: 'POST', body: { body: document.getElementById('eBody').value, mode } });
            document.getElementById('mdPreview').innerHTML = r.html;
          } catch (e) { toast(e.message, 'error'); }
        }
      });
    });

    // Tags
    let tagState = tags.slice();
    function renderTags() {
      document.getElementById('eTagList').innerHTML = tagState.map((t, i) =>
        `<span class="tag-chip">${esc(t)}<button data-i="${i}">×</button></span>`).join('');
      document.getElementById('eTagList').querySelectorAll('button').forEach(b => {
        b.addEventListener('click', () => { tagState.splice(Number(b.dataset.i), 1); renderTags(); });
      });
    }
    renderTags();
    document.getElementById('eTagInput').addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.value.trim()) {
        e.preventDefault();
        tagState.push(e.target.value.trim());
        e.target.value = '';
        renderTags();
      }
    });

    // Cover preview
    const coverInput = document.getElementById('eCover');
    if (coverInput) {
      coverInput.addEventListener('input', () => {
        const img = document.getElementById('coverPreview');
        img.src = coverInput.value;
        img.classList.toggle('hidden', !coverInput.value);
      });
    }

    // Image uploads are normalized to WebP by the server before use.
    const coverFileInput = document.getElementById('eCoverFile');
    if (coverFileInput) {
      coverFileInput.addEventListener('change', async () => {
        const file = coverFileInput.files && coverFileInput.files[0];
        if (!file) return;

        const status = document.getElementById('eCoverUploadStatus');
        const coverField = document.getElementById('eCover');
        const preview = document.getElementById('coverPreview');

        try {
          if (status) status.textContent = 'Uploading…';

          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Could not read image'));
            reader.readAsDataURL(file);
          });

          const result = await api('/api/media', {
            method: 'POST',
            body: { name: file.name, data: dataUrl }
          });

          if (coverField) coverField.value = result.url || '';
          if (preview && result.url) {
            preview.src = result.url;
            preview.classList.remove('hidden');
          }
          if (status) status.textContent = 'Uploaded';
          toast('Cover uploaded', 'success');
        } catch (err) {
          if (status) status.textContent = 'Upload failed';
          toast(err.message || 'Cover upload failed', 'error');
        } finally {
          coverFileInput.value = '';
        }
      });
    }
    // Gemini editorial assistant
    const aiResult = document.getElementById('aiResult');
    const aiRunBtn = document.getElementById('aiRunBtn');

    if (aiRunBtn) {
      aiRunBtn.addEventListener('click', async () => {
        const actions = Array.from(document.querySelectorAll('.ai-tool-checkbox:checked')).map(el => el.value);
        if (!actions.length) return toast('Select at least one AI tool checkbox', 'error');
        const originalText = document.getElementById('eBody').value.trim();
        if (!originalText) return toast('Write a draft in the editor first', 'error');

        aiResult.classList.remove('hidden');
        aiResult.innerHTML = '<div class="ai-loading">Running selected AI tools…</div>';
        aiRunBtn.disabled = true;

        try {
          const r = await api('/api/ai', {
            method: 'POST',
            body: {
              actions,
              body: originalText,
              meta: {
                title: document.getElementById('eTitle')?.value || post.data.title || '',
                type: TYPE_LABELS[type] || 'Essay',
                category: document.getElementById('eCategory')?.value || post.data.category || ''
              }
            }
          });

          const res = r.result || {};
          let html = `<div class="ai-step">`;

          if (res.title || res.subtitle) {
            html += `<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid var(--border);">`;
            if (res.title) html += `<b>Suggested Title:</b> ${esc(res.title)}<br>`;
            if (res.subtitle) html += `<span class="small-note"><b>Subtitle:</b> ${esc(res.subtitle)}</span><br>`;
            html += `<button type="button" class="btn btn-sm" id="aiApplyTitle" style="margin-top:5px;">Apply Title & Subtitle</button></div>`;
          }

          if (res.tags && res.tags.length) {
            html += `<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid var(--border);">`;
            html += `<b>Suggested Tags:</b> ${res.tags.map(t => `<span class="type-chip">${esc(t)}</span>`).join(' ')}<br>`;
            html += `<button type="button" class="btn btn-sm" id="aiApplyTags" style="margin-top:5px;">Apply Tags</button></div>`;
          }

          if (res.preview) {
            html += `<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid var(--border);">`;
            html += `<b>Preview Text:</b> ${esc(res.preview)}<br>`;
            html += `<button type="button" class="btn btn-sm" id="aiApplyPreview" style="margin-top:5px;">Apply Preview Text</button></div>`;
          }

          if (res.report) {
            const rep = res.report;
            html += `<div style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border);"><b>Fact Check:</b> ${esc(rep.overall || 'Complete')}`;
            const fcSections = [
              ['verified', '🟢 Verified', '#16a34a', 'rgba(22,163,74,0.10)'],
              ['questionable', '🟡 Needs Context / Questionable', '#ca8a04', 'rgba(202,138,4,0.12)'],
              ['unsupported', '🔴 Unsupported / Inaccurate', '#dc2626', 'rgba(220,38,38,0.10)']
            ];
            for (const [key, label, borderCol, bgCol] of fcSections) {
              const items = rep[key] || [];
              if (!items.length) continue;
              html += `<h4 style="color:${borderCol};margin:8px 0 4px;">${label} (${items.length})</h4>` + items.map(x =>
                `<div class="claim" style="border-left:3px solid ${borderCol};background:${bgCol};padding:6px 8px;margin-bottom:6px;border-radius:4px;"><b>${esc(x.claim || '')}</b><br>${esc(x.reason || x.issue || '')}${x.source ? `<br><span class="small-note">Source: ${esc(x.source)}</span>` : ''}${x.suggested_change ? `<br><span class="small-note">Suggested: ${esc(x.suggested_change)}</span>` : ''}</div>`
              ).join('');
            }
            html += `</div>`;
          }

          if (res.changes && res.changes.length) {
            html += `<div><b>Changes:</b><ul>${res.changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>`;
          }

          if (res.notes) {
            html += `<div class="small-note" style="margin-top:6px;">${esc(res.notes)}</div>`;
          }

          if (res.rewritten) {
            html += `<div style="margin-top:12px;display:flex;flex-direction:column;gap:6px;">
              <button type="button" class="btn btn-primary" id="aiApplyAll">Apply All (Text, Title, Tags, Preview)</button>
              <button type="button" class="btn btn-sm" id="aiApplyText">Apply Text Only</button>
            </div>`;
          }

          html += `</div>`;
          aiResult.innerHTML = html;

          // Wire up apply handlers
          const btnApplyText = document.getElementById('aiApplyText');
          if (btnApplyText) {
            btnApplyText.addEventListener('click', () => {
              if (res.rewritten) {
                document.getElementById('eBody').value = res.rewritten;
                toast('Rewritten text applied to editor', 'success');
              }
            });
          }

          const btnApplyTitle = document.getElementById('aiApplyTitle');
          if (btnApplyTitle) {
            btnApplyTitle.addEventListener('click', () => {
              if (res.title && document.getElementById('eTitle')) document.getElementById('eTitle').value = res.title;
              if (res.subtitle && document.getElementById('eSubtitle')) document.getElementById('eSubtitle').value = res.subtitle;
              toast('Title & subtitle applied', 'success');
            });
          }

          const btnApplyTags = document.getElementById('aiApplyTags');
          if (btnApplyTags) {
            btnApplyTags.addEventListener('click', () => {
              if (res.tags && Array.isArray(res.tags)) {
                res.tags.forEach(t => { if (!tagState.includes(t)) tagState.push(t); });
                renderTags();
                toast('Tags applied', 'success');
              }
            });
          }

          const btnApplyPreview = document.getElementById('aiApplyPreview');
          if (btnApplyPreview) {
            btnApplyPreview.addEventListener('click', () => {
              const prevEl = document.getElementById('ePreviewText');
              if (prevEl && res.preview) {
                prevEl.value = res.preview;
                toast('Preview text applied', 'success');
              }
            });
          }

          const btnApplyAll = document.getElementById('aiApplyAll');
          if (btnApplyAll) {
            btnApplyAll.addEventListener('click', () => {
              if (res.rewritten) document.getElementById('eBody').value = res.rewritten;
              if (res.title && document.getElementById('eTitle')) document.getElementById('eTitle').value = res.title;
              if (res.subtitle && document.getElementById('eSubtitle')) document.getElementById('eSubtitle').value = res.subtitle;
              if (res.tags && Array.isArray(res.tags)) {
                res.tags.forEach(t => { if (!tagState.includes(t)) tagState.push(t); });
                renderTags();
              }
              const prevEl = document.getElementById('ePreviewText');
              if (prevEl && res.preview) prevEl.value = res.preview;
              toast('All AI content applied!', 'success');
            });
          }

        } catch (err) {
          aiResult.innerHTML = `<span style="color:var(--danger);">${esc(err.message)}</span>`;
        } finally {
          aiRunBtn.disabled = false;
        }
      });
    }

    const publishStatusEl = document.getElementById('ePublishStatus');
    const dateLabelEl = document.getElementById('eDateLabel');
    const scheduleNoteEl = document.getElementById('eScheduleNote');
    function updatePublishStatusUI() {
      const scheduled = publishStatusEl.value === 'scheduled';
      dateLabelEl.textContent = scheduled ? 'Publish date' : 'Date';
      scheduleNoteEl.classList.toggle('hidden', !scheduled);
    }
    publishStatusEl.addEventListener('change', updatePublishStatusUI);
    const schedTomorrowBtn = document.getElementById('eScheduleTomorrow');
    if (schedTomorrowBtn) {
      schedTomorrowBtn.addEventListener('click', () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        publishStatusEl.value = 'scheduled';
        document.getElementById('eDate').value = `${yyyy}-${mm}-${dd}`;
        updatePublishStatusUI();
        toast('Set to publish tomorrow at 10:00 AM IST — click Save changes to confirm', 'success');
      });
    }
    updatePublishStatusUI();

    document.getElementById('eSave').addEventListener('click', async () => {
      const publishStatus = publishStatusEl.value;
      const selectedDate = document.getElementById('eDate').value;
      const targetType = document.getElementById('eTypeSelect') ? document.getElementById('eTypeSelect').value : type;
      const data = Object.assign({}, post.data, {
        type: TYPE_LABELS[targetType] || TYPE_LABELS[type],
        published: publishStatus === 'published',
        publishStatus,
        date: selectedDate,
        tags: tagState,
      });
      if (publishStatus === 'scheduled') {
        if (!selectedDate) return toast('Choose a publish date', 'error');
        data.scheduledDate = selectedDate;
      } else {
        delete data.scheduledDate;
      }
      if (targetType !== 'note') {
        const titleEl = document.getElementById('eTitle');
        data.title = titleEl ? titleEl.value.trim() : (post.data.title || '');
        const subEl = document.getElementById('eSubtitle');
        data.subtitle = subEl ? subEl.value.trim() : (post.data.subtitle || '');
        const catEl = document.getElementById('eCategory');
        data.category = catEl ? catEl.value : (post.data.category || '');
        const covEl = document.getElementById('eCover');
        data.cover = covEl ? covEl.value.trim() : (post.data.cover || '');
        const prevEl = document.getElementById('ePreviewText');
        if (prevEl) data.preview = prevEl.value.trim();
        if (!data.title) return toast('Title is required', 'error');
      } else {
        const titleEl = document.getElementById('eTitle');
        if (titleEl && titleEl.value.trim()) data.title = titleEl.value.trim();
      }
      if (targetType === 'review') {
        const revEl = document.getElementById('eReviewType');
        if (revEl) data.reviewType = revEl.value;
        const ratEl = document.getElementById('eRating');
        if (ratEl) data.rating = Number(ratEl.value || 0);
      }

      if (targetType === 'verse') {
        const verEl = document.getElementById('eVerseFormat');
        if (verEl) data.format = verEl.value;
      }

      const body = document.getElementById('eBody').value;
      try {
        if (isNew) {
          const r = await api(`/api/posts/${targetType}`, { method: 'POST', body: { data, body } });
          toast('Created', 'success');
          location.hash = `#/editor/edit/${targetType}/${r.slug}`;
        } else {
          const r = await api(`/api/posts/${type}/${slug}`, { method: 'PUT', body: { newType: targetType, data, body } });
          toast(r.typeId !== type ? `Moved to ${TYPE_LABELS[r.typeId] || r.typeId} and saved` : 'Saved', 'success');
          if (r.typeId !== type || r.slug !== slug) {
            location.hash = `#/editor/edit/${r.typeId}/${r.slug}`;
          }
        }
      } catch (e) {
        toast(e.message, 'error');
      }
    });

    const delBtn = document.getElementById('eDelete');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm('Delete this post permanently?')) return;
      await api(`/api/posts/${type}/${slug}`, { method: 'DELETE' });
      toast('Deleted', 'success');
      location.hash = '#/posts';
    });
  }

  // ------------------------------------------------------------------
  // Custom pages
  // ------------------------------------------------------------------
  async function renderPages() {
    main.innerHTML = '<div class="page-title">Pages</div><div class="page-sub">Loading…</div>';
    const list = await api('/api/pages');
    main.innerHTML = `
      <div class="page-title">Pages</div>
      <div class="page-sub">Unlimited custom pages — About, Colophon, Contact, whatever you need.</div>
      <div class="toolbar"><div style="flex:1;"></div><a href="#/page-editor/new" class="btn btn-primary">+ New Page</a></div>
      <table class="post-table">
        <thead><tr><th>Title</th><th>URL</th><th></th></tr></thead>
        <tbody>
          ${list.map(p => `
            <tr>
              <td class="c-title"><a class="row-title" href="#/page-editor/${p.slug}">${esc(p.title)}</a></td>
              <td class="small-note">/${p.slug === 'about' ? 'about' : p.slug}/</td>
              <td class="row-actions">
                <a class="btn btn-sm" href="#/page-editor/${p.slug}">Edit</a>
                <button class="btn btn-sm btn-danger" data-del="${p.slug}">Delete</button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    `;
    main.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this page?')) return;
        await api(`/api/pages/${btn.dataset.del}`, { method: 'DELETE' });
        toast('Page deleted', 'success');
        renderPages();
      });
    });
  }

  async function renderPageEditor(slugParam) {
    const isNew = slugParam === 'new';
    let page = { slug: '', data: { title: '', showInNav: false, navLabel: '', navOrder: 50 }, body: '' };
    if (!isNew) page = await api(`/api/pages/${slugParam}`);

    main.innerHTML = `
      <div class="page-title">${isNew ? 'New Page' : 'Edit Page'}</div>
      <div class="page-sub">Custom static page rendered with the site's default page template.</div>
      <div class="editor-grid">
        <div class="editor-main">
          <input type="text" id="pTitle" class="editor-title-input" placeholder="Page title" value="${esc(page.data.title || '')}">
          <div class="editor-tabs">
            <div class="editor-tab active" data-tab="write">Write</div>
            <div class="editor-tab" data-tab="preview">Preview</div>
          </div>
          <div id="tabWrite"><textarea id="pBody" class="markdown-textarea">${esc(page.body || '')}</textarea></div>
          <div id="tabPreview" class="hidden"><div id="pPreview" class="md-preview"></div></div>
        </div>
        <div class="editor-sidebar">
          <div class="panel">
            <label>URL slug</label>
            <input type="text" id="pSlug" value="${esc(page.slug || '')}" ${page.slug === 'about' ? 'disabled' : ''} style="width:100%;">
            <div class="small-note">Page will be published at /slug/</div>
          </div>
          <div class="panel">
            <div class="toggle-row"><label style="margin:0;">Show in nav</label><input type="checkbox" id="pShowNav" ${page.data.showInNav ? 'checked' : ''}></div>
            <div style="margin-top:12px;"><label>Nav label</label><input type="text" id="pNavLabel" value="${esc(page.data.navLabel || '')}" style="width:100%;"></div>
          </div>
          <div class="editor-save-row">
            ${isNew ? '' : `<button class="btn btn-danger" id="pDelete">Delete</button>`}
            <button class="btn btn-primary" id="pSave">${isNew ? 'Create' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    `;

    document.querySelectorAll('.editor-tab').forEach(tabEl => {
      tabEl.addEventListener('click', async () => {
        document.querySelectorAll('.editor-tab').forEach(t => t.classList.remove('active'));
        tabEl.classList.add('active');
        const isPreview = tabEl.dataset.tab === 'preview';
        document.getElementById('tabWrite').classList.toggle('hidden', isPreview);
        document.getElementById('tabPreview').classList.toggle('hidden', !isPreview);
        if (isPreview) {
          const body = document.getElementById('pBody').value;
          const r = await api('/api/render', { method: 'POST', body: { body } });
          document.getElementById('pPreview').innerHTML = r.html;
        }
      });
    });

    document.getElementById('pSave').addEventListener('click', async () => {
      const title = document.getElementById('pTitle').value.trim();
      if (!title) return toast('Title is required', 'error');
      const data = {
        title,
        showInNav: document.getElementById('pShowNav').checked,
        navLabel: document.getElementById('pNavLabel').value.trim() || title,
        published: true,
      };
      const body = document.getElementById('pBody').value;
      const slugVal = document.getElementById('pSlug').value.trim();
      try {
        if (isNew) {
          const r = await api('/api/pages', { method: 'POST', body: { slug: slugVal, data, body } });
          toast('Page created', 'success');
          location.hash = `#/page-editor/${r.slug}`;
        } else {
          await api(`/api/pages/${page.slug}`, { method: 'PUT', body: { slug: slugVal, data, body } });
          toast('Saved', 'success');
        }
      } catch (e) { toast(e.message, 'error'); }
    });

    const delBtn = document.getElementById('pDelete');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm('Delete this page?')) return;
      await api(`/api/pages/${page.slug}`, { method: 'DELETE' });
      toast('Deleted', 'success');
      location.hash = '#/pages';
    });
  }

  // ------------------------------------------------------------------
  // Media
  // ------------------------------------------------------------------
  async function renderMedia() {
    main.innerHTML = `
      <div class="page-title">Media</div>
      <div class="page-sub">Upload cover images and other assets. Files live in /assets/uploads.</div>
      <div class="dropzone" id="dropzone">Click or drag images here to upload</div>
      <input type="file" id="fileInput" accept="image/*" multiple class="hidden">
      <div class="media-grid" id="mediaGrid"></div>
    `;
    async function load() {
      const files = await api('/api/media');
      document.getElementById('mediaGrid').innerHTML = files.map(f => `
        <div class="media-item">
          <img src="${esc(f.url)}" loading="lazy">
          <div class="media-item-meta">
            <span class="media-item-name" title="${esc(f.name)}">${esc(f.name)}</span>
            <button class="btn btn-sm btn-danger" data-del="${esc(f.name)}" style="padding:2px 7px;">×</button>
          </div>
        </div>
      `).join('') || '<div class="small-note">No media uploaded yet.</div>';
      document.getElementById('mediaGrid').querySelectorAll('[data-del]').forEach(btn => {
        btn.addEventListener('click', async () => {
          await api(`/api/media/${encodeURIComponent(btn.dataset.del)}`, { method: 'DELETE' });
          load();
        });
      });
    }

    const dz = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    dz.addEventListener('click', () => fileInput.click());
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', e => uploadFiles(e.dataTransfer.files));
    fileInput.addEventListener('change', e => uploadFiles(e.target.files));

    async function uploadFiles(fileList) {
      for (const file of fileList) {
        const dataUrl = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
        const r = await api('/api/media', { method: 'POST', body: { name: file.name, data: dataUrl } });
      }
      toast('Uploaded', 'success');
      load();
    }
    load();
  }

  // ------------------------------------------------------------------
  // Git & Publish
  // ------------------------------------------------------------------
  async function renderGit() {
    main.innerHTML = '<div class="page-title">Git &amp; Publish</div><div class="page-sub">Loading…</div>';
    const status = await api('/api/git/status');
    main.innerHTML = `
      <div class="page-title">Git &amp; Publish</div>
      <div class="page-sub">Branch <b>${esc(status.branch)}</b> · ${status.ahead != null ? status.ahead + ' ahead, ' + status.behind + ' behind origin' : 'no upstream tracking'}</div>

      <div class="panel">
        <div class="panel-title">Working tree ${status.files.length ? '(' + status.files.length + ' changed)' : '(clean)'}</div>
        <div class="git-file-list">
          ${status.files.map(f => `<div class="git-file-row"><span class="git-file-code">${esc(f.code || '?')}</span><span>${esc(f.file)}</span></div>`).join('') || '<div class="small-note">Nothing to commit.</div>'}
        </div>
      </div>

      <div class="panel">
        <div class="panel-title">Sync</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn" id="btnPull">Git Pull</button>
          <button class="btn" id="btnPush">Git Push</button>
        </div>
      </div>

      <div class="panel">
        <div class="panel-title">Commit</div>
        <input type="text" id="commitMsg" placeholder="Commit message" style="width:100%;margin-bottom:10px;">
        <button class="btn" id="btnCommit">Commit changes</button>
      </div>

      <div class="panel">
        <div class="panel-title">Publish</div>
        <div class="small-note" style="margin-bottom:10px;">Builds the static site, commits everything, and pushes to GitHub — in one step.</div>
        <input type="text" id="publishMsg" placeholder="Publish message (optional)" style="width:100%;margin-bottom:10px;">
        <button class="btn btn-primary" id="btnPublish">Publish site</button>
      </div>

      <div id="gitLogOutput"></div>
    `;

    function showLog(entries) {
      const box = document.getElementById('gitLogOutput');
      box.innerHTML = '<div class="publish-log">' + entries.map(l =>
        `$ ${esc(l.step || l.cmd || '')}\n${esc(l.stdout || '')}${l.stderr ? '\n' + esc(l.stderr) : ''}`
      ).join('\n\n') + '</div>';
    }

    document.getElementById('btnPull').addEventListener('click', async () => {
      const r = await api('/api/git/pull', { method: 'POST' });
      showLog([Object.assign({ step: 'git pull' }, r)]);
      toast(r.ok ? 'Pulled latest' : 'Pull failed', r.ok ? 'success' : 'error');
      renderGit();
    });
    document.getElementById('btnPush').addEventListener('click', async () => {
      const r = await api('/api/git/push', { method: 'POST' });
      showLog([Object.assign({ step: 'git push' }, r)]);
      toast(r.ok ? 'Pushed' : 'Push failed', r.ok ? 'success' : 'error');
      renderGit();
    });
    document.getElementById('btnCommit').addEventListener('click', async () => {
      const message = document.getElementById('commitMsg').value.trim() || 'Update content';
      const r = await api('/api/git/commit', { method: 'POST', body: { message } });
      showLog([Object.assign({ step: 'git commit' }, r)]);
      toast(r.ok ? 'Committed' : 'Commit failed', r.ok ? 'success' : 'error');
      renderGit();
    });
    document.getElementById('btnPublish').addEventListener('click', async () => {
      const message = document.getElementById('publishMsg').value.trim() || 'Publish site update';
      const btn = document.getElementById('btnPublish');
      btn.disabled = true; btn.textContent = 'Publishing…';
      try {
        const r = await api('/api/publish', { method: 'POST', body: { message } });
        showLog(r.log);
        toast('Published', 'success');
      } catch (e) {
        toast(e.message, 'error');
      }
      btn.disabled = false; btn.textContent = 'Publish site';
    });
  }

  checkAuth();
})();
