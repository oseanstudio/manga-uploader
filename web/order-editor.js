(function (root) {
  'use strict';
  var M = root.MangaLayout;
  function el(tag, cls, text) { var node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }
  function button(text, action, disabled) { var node = el('button', '', text); node.type = 'button'; node.disabled = !!disabled; node.addEventListener('click', action); return node; }
  function Editor(container, callbacks) {
    this.container = container; this.callbacks = callbacks; this.cache = new Map(); this.generation = 0;
    var self = this;
    this.pointerDown = function (event) { self.beginDrag(event); };
    this.blockClick = function (event) { if (self.suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); } };
    this.blockNativeDrag = function (event) { event.preventDefault(); };
    container.addEventListener('pointerdown', this.pointerDown);
    container.addEventListener('click', this.blockClick, true);
    container.addEventListener('dragstart', this.blockNativeDrag);
  }
  Editor.prototype.destroy = function () {
    this.endDrag(); this.generation++; this.container.replaceChildren(); this.cache.clear();
    this.container.removeEventListener('pointerdown', this.pointerDown);
    this.container.removeEventListener('click', this.blockClick, true);
    this.container.removeEventListener('dragstart', this.blockNativeDrag);
  };
  Editor.prototype.select = function (id) {
    var changed = this.visibleSelectionId !== id;
    this.visibleSelectionId = id;
    if (this.state) this.state.selectedId = id;
    this.container.querySelectorAll('[data-drag-id]').forEach(function (node) {
      var selected = node.dataset.dragId === String(id);
      node.classList.toggle('oe-selected', selected);
      if (node.classList.contains('oe-art')) node.setAttribute('aria-pressed', String(selected));
    });
    if (changed && !this.rendering) this.renderOptions();
  };
  // Pointer sorting also works when the desktop wrapper intercepts native file
  // drops. No browser HTML drag session or external file overlay is involved.
  Editor.prototype.beginDrag = function (event) {
    if (event.button !== 0 || !this.state || this.state.busy || this.drag) return;
    var handle = event.target.closest('.oe-art');
    if (!handle) return;
    var source = handle.closest('[data-drag-id]'), self = this;
    if (!source) return;
    var entry = this.state.entries.find(function (item) { return String(item.id) === source.dataset.dragId; });
    if (!entry) return;
    this.drag = {id: entry.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, active: false, target: null};
    this.dragMove = function (e) {
      var drag = self.drag;
      if (!drag || e.pointerId !== drag.pointer) return;
      drag.x = e.clientX; drag.y = e.clientY;
      if (!drag.active && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= 7) {
        drag.active = true; self.suppressClick = true;
        self.container.setPointerCapture(drag.pointer);
        document.body.classList.add('oe-sorting');
        self.container.querySelectorAll('[data-drag-id]').forEach(function (node) { if (node.dataset.dragId === String(entry.id)) node.classList.add('oe-drag-source'); });
        drag.ghost = el('div', 'oe-drag-preview');
        var image = el('img'); image.src = self.callbacks.getUrl(entry); image.alt = '';
        drag.label = el('span', '', entry.name); drag.ghost.append(image, drag.label); document.body.append(drag.ghost);
        self.dragFrame();
      }
      if (drag.active) { e.preventDefault(); self.updateDragTarget(); }
    };
    this.dragUp = function (e) { if (self.drag && e.pointerId === self.drag.pointer) self.endDrag(e.type === 'pointerup'); };
    this.dragEscape = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); self.endDrag(); } };
    document.addEventListener('pointermove', this.dragMove, {passive: false});
    document.addEventListener('pointerup', this.dragUp);
    document.addEventListener('pointercancel', this.dragUp);
    document.addEventListener('keydown', this.dragEscape, true);
  };
  Editor.prototype.updateDragTarget = function () {
    var drag = this.drag;
    if (!drag || !drag.active) return;
    drag.ghost.style.left = (drag.x + 14) + 'px'; drag.ghost.style.top = (drag.y + 14) + 'px';
    var hit = document.elementFromPoint(drag.x, drag.y), target = hit && hit.closest('[data-drag-id]');
    if (!target || !this.container.contains(target) || target.dataset.dragId === String(drag.id)) target = null;
    drag.target = target ? target.dataset.dragId : null;
    this.container.querySelectorAll('[data-drag-id]').forEach(function (node) { node.classList.toggle('oe-drop-target', drag.target != null && node.dataset.dragId === drag.target); });
    var at = this.state.entries.findIndex(function (entry) { return String(entry.id) === drag.target; });
    drag.label.textContent = at >= 0 ? 'Drop to move to position ' + (at + 1) : 'Drag onto another page · Esc cancels';
  };
  Editor.prototype.dragFrame = function () {
    var self = this, drag = self.drag;
    if (!drag || !drag.active) return;
    var bounds = self.container.getBoundingClientRect();
    if (drag.x >= bounds.left && drag.x <= bounds.right) {
      if (drag.y < 64) window.scrollBy(0, -14);
      else if (drag.y > window.innerHeight - 64) window.scrollBy(0, 14);
    }
    self.updateDragTarget();
    drag.frame = requestAnimationFrame(function () { self.dragFrame(); });
  };
  Editor.prototype.endDrag = function (apply) {
    var drag = this.drag;
    if (!drag) return;
    this.drag = null;
    cancelAnimationFrame(drag.frame);
    document.removeEventListener('pointermove', this.dragMove);
    document.removeEventListener('pointerup', this.dragUp);
    document.removeEventListener('pointercancel', this.dragUp);
    document.removeEventListener('keydown', this.dragEscape, true);
    if (this.container.hasPointerCapture(drag.pointer)) this.container.releasePointerCapture(drag.pointer);
    if (drag.ghost) drag.ghost.remove();
    document.body.classList.remove('oe-sorting');
    this.container.querySelectorAll('.oe-drag-source,.oe-drop-target').forEach(function (node) { node.classList.remove('oe-drag-source', 'oe-drop-target'); });
    var self = this;
    setTimeout(function () { self.suppressClick = false; }, 0);
    if (apply && drag.active && drag.target != null) {
      var from = self.state.entries.findIndex(function (entry) { return entry.id === drag.id; });
      var to = self.state.entries.findIndex(function (entry) { return String(entry.id) === drag.target; });
      if (from >= 0 && to >= 0 && from !== to) self.callbacks.onMove(from, to);
    } else if (drag.active) self.render(self.state);
    if (self.scanPending) { self.scanPending = false; setTimeout(function () { if (!self.drag) self.render(self.state, true); }, 0); }
  };
  Editor.prototype.load = function (entry) {
    var self = this;
    if (self.cache.has(entry.id)) return self.cache.get(entry.id).promise;
    var record = {};
    self.cache.set(entry.id, record);
    record.promise = Promise.resolve().then(function () { return self.callbacks.loadSample(entry); }).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var image = new Image(), url = URL.createObjectURL(blob);
        image.onload = function () {
          try {
            var canvas = document.createElement('canvas'); canvas.width = 192; canvas.height = 384;
            var context = canvas.getContext('2d', {willReadFrequently: true});
            context.drawImage(image, 0, 0, 192, 384);
            record.sample = M.sample(context.getImageData(0, 0, 192, 384).data, 192, 384);
            record.width = image.naturalWidth; record.height = image.naturalHeight;
            resolve(record);
          } catch (error) { reject(error); }
          finally { URL.revokeObjectURL(url); }
        };
        image.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Image could not be decoded')); };
        image.src = url;
      });
    }).catch(function () { record.error = true; return record; });
    return record.promise;
  };
  Editor.prototype.zoom = function (entries, proposal) {
    var overlay = el('div', 'oe-lightbox'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-label', 'Inspect center seam');
    var close = button('Close enlarged view', function () { overlay.remove(); document.removeEventListener('keydown', key); });
    var key = function (event) { if (event.key === 'Escape') { event.stopImmediatePropagation(); close.click(); } };
    document.addEventListener('keydown', key, true);
    close.addEventListener('click', function () { document.removeEventListener('keydown', key, true); });
    overlay.append(close, el('p', '', entries.map(function (entry) { return entry.name; }).join('  |  ')));
    if (proposal) overlay.append(el('p', 'oe-proposal-note', 'Compare the join before pairing.'));
    var images = el('div', 'oe-zoom-images');
    entries.forEach(function (entry) { var img = el('img'); img.src = this.callbacks.getUrl(entry); img.alt = entry.name; images.append(img); }, this);
    overlay.append(images);
    if (proposal) overlay.append(button('Use this pairing', function () { self.callbacks.onPair(proposal.anchorId,proposal.partnerId,proposal.placement); close.click(); }, this.state.busy));
    var self = this;
    document.body.append(overlay); close.focus();
  };
  Editor.prototype.buildRecommendations = function () {
    var self = this, blocked = {}, locked = {};
    self.recommendations = new Map();
    if (!self.assessment.complete) return;
    self.models.forEach(function (model) {
      if (model.review === 'confirmed' || model.review === 'separate') model.logical.forEach(function (entry) { blocked[entry.id] = true; });
    });
    if (self.callbacks.getPartner) self.entries.forEach(function (entry) { var partner = self.callbacks.getPartner(entry.id); if (partner != null) locked[entry.id] = partner; });
    self.models.filter(function (model) { return model.attention; }).forEach(function (model) {
      var suggestions = [];
      model.logical.forEach(function (entry) {
        var ranked = M.recommend(entry,self.entries,{direction:'ltr',blocked:blocked,locked:locked});
        self.recommendations.set(entry.id,ranked); suggestions = suggestions.concat(ranked);
      });
      model.suggestion = suggestions.sort(function (a,b) { return b.score - a.score; })[0] || null;
    });
  };
  Editor.prototype.renderRecommendations = function (panel, entry, model) {
    if (!model || !model.attention) return;
    var self = this, ranked = (self.recommendations && self.recommendations.get(entry.id)) || [];
    var section = el('section','oe-recommendations'); section.setAttribute('aria-label','Suggested page partners');
    section.append(el('strong','','Compare joins'));
    if (!self.assessment.complete) section.append(el('p','oe-match-note','Checking artwork…'));
    else if (!ranked.length) section.append(el('p','oe-match-note','No useful edge detail. Choose a display below.'));
    else {
      var cards = el('div','oe-candidates');
      ranked.forEach(function (suggestion) {
        var candidate = self.entries.find(function (p) { return p.id === suggestion.partnerId; });
        var logical = [suggestion.firstId,suggestion.secondId].map(function (id) { return self.entries.find(function (p) { return p.id === id; }); });
        var displayed = logical;
        var card = el('div','oe-candidate');
        var strength = suggestion.strength === 'strong' ? 'Strong match' : suggestion.strength === 'weak' ? 'Low confidence' : 'Possible match';
        card.append(el('strong','','Page ' + (self.entries.indexOf(candidate)+1) + ' · ' + strength));
        card.title=candidate.name; card.append(el('span','oe-match-note',suggestion.placement === 'after' ? 'After this page' : 'Before this page'));
        var preview = button('',function () { self.zoom(displayed,suggestion); },self.state.busy); preview.className = 'oe-candidate-preview'; preview.setAttribute('aria-label','Preview suggested join with page ' + (self.entries.indexOf(candidate)+1));
        displayed.forEach(function (p) { var img=el('img'); img.src=self.callbacks.getUrl(p); img.alt=p.name; preview.append(img); });
        card.append(preview,button('Use this pairing',function () { self.callbacks.onPair(suggestion.anchorId,suggestion.partnerId,suggestion.placement); },self.state.busy));
        cards.append(card);
      });
      section.append(cards);
    }
    panel.append(section);
  };
  Editor.prototype.groupModels = function (entries, state) {
    var self = this, C = self.callbacks;
    return M.groups(entries).map(function (group) {
      var logical = group.map(function (index) { return entries[index]; });
      var displayed = M.visual(group, 'ltr').map(function (index) { return entries[index]; });
      var review = group.length === 2 ? C.getReview(logical[0].id, logical[1].id) : '', status;
      if (group.length === 2) {
        status = M.assess(displayed[0], displayed[1], entries);
        if (displayed.some(function (entry) { return (self.cache.get(entry.id) || {}).error; })) status = {level: 'review', text: 'Image unreadable · use Recheck edges in More options'};
        if (review === 'confirmed') status = {level: 'confirmed', text: 'Spread confirmed by you'};
        else if (review === 'separate') status = {level: 'unknown', text: 'Independent pages · no connecting artwork expected'};
        else if (review === 'join' && status.level !== 'match') status = {level: status.level === 'unknown' ? 'review' : 'warning', text: 'Connecting artwork expected · ' + status.text};
        else if (status.level === 'warning' && status.suggested == null && !status.reversed) status.level = 'review';
      } else {
        var entry = displayed[0];
        status = {level: M.single(entry) ? 'single' : 'review', text: M.cover(entry) ? 'Cover · shown alone' : M.single(entry) ? 'Single page · shown alone' : 'Unpaired page · check whether it needs a partner'};
      }
      var brokenPartner = null;
      if (C.getPartner && review !== 'confirmed' && review !== 'separate') logical.forEach(function (entry) {
        var other = C.getPartner(entry.id);
        if (other != null && !logical.some(function (item) { return item.id === other; })) brokenPartner = {id: entry.id, other: other};
      });
      if (brokenPartner) {
        var partnerEntry = entries.find(function (entry) { return entry.id === brokenPartner.other; });
        status = {level: 'warning', text: 'Previously connected spread separated · check ' + (partnerEntry ? partnerEntry.name : 'its partner page')};
      }
      var attention = status.level === 'warning' || status.level === 'review' || (group.length === 2 && status.level === 'unknown' && review !== 'separate');
      return {group: group, logical: logical, displayed: displayed, review: review, status: status, brokenPartner: brokenPartner, attention: attention};
    });
  };
  Editor.prototype.renderOptions = function () {
    var self = this, C = self.callbacks, state = self.state, panel = self.inspector;
    if (!panel) return;
    panel.hidden = !self.optionsOpen;
    self.optionsButton.setAttribute('aria-expanded', String(!!self.optionsOpen));
    if (!self.optionsOpen) return;
    panel.replaceChildren();
    var entry = self.entries.find(function (item) { return item.id === state.selectedId; }) || self.entries[0];
    if (!entry) return;
    var index = self.entries.indexOf(entry), model = self.models.find(function (item) { return item.logical.some(function (p) { return p.id === entry.id; }); });
    var heading = el('strong', 'oe-option-title', 'Page ' + (index + 1) + ' · ' + entry.name);
    panel.append(heading);
    var fields = el('div', 'oe-fields');
    function field(text, input) { var label = el('label', '', text); label.append(input); fields.append(label); }
    var name = el('input'); name.value = entry.name; name.spellcheck = false; name.disabled = state.busy; name.setAttribute('aria-label', 'Filename for page ' + (index + 1));
    name.addEventListener('change', function () { C.onName(entry.id, name.value); }); field('Filename', name);
    var position = el('input'); position.type = 'number'; position.min = 1; position.max = self.entries.length; position.value = index + 1; position.disabled = state.busy; position.setAttribute('aria-label', 'Position for ' + entry.name);
    function move() { var at = Math.max(0, Math.min(self.entries.length - 1, Number(position.value) - 1)); if (Number.isInteger(at) && at !== index) C.onMove(index, at); }
    position.addEventListener('change', move); position.addEventListener('keydown', function (event) { if (event.key === 'Enter') { event.preventDefault(); move(); } }); field('Move to position', position);
    if (model && model.group.length === 2) {
      var review = el('select'); review.setAttribute('aria-label', 'Spread review'); review.disabled = state.busy;
      [['','Check automatically'],['join','Connecting artwork expected'],['separate','Independent pages'],['confirmed','Confirmed correct']].forEach(function (item) { var option = el('option', '', item[1]); option.value = item[0]; review.append(option); });
      review.value = model.review; review.addEventListener('change', function () { C.onReview(model.logical[0].id, model.logical[1].id, review.value); }); field('Spread artwork', review);
    }
    panel.append(fields);
    if (model) {
      var foot = el('div', 'oe-option-foot'); foot.append(el('span', 'oe-reason', model.status.text));
      foot.append(button(model.group.length === 2 ? 'Inspect spread' : 'Inspect page', function () { self.zoom(model.displayed); }, state.busy));
      if (model.group.length === 2) foot.append(button('Swap partners', function () { C.onMove(model.group[0], model.group[1]); }, state.busy));
      if (model.brokenPartner) foot.append(button('Clear previous pairing', function () { C.onReview(model.brokenPartner.id, model.brokenPartner.other, ''); }, state.busy));
      panel.append(foot);
    }
    var settings = el('details', 'oe-settings'); settings.open = !!self.chapterSettingsOpen;
    settings.append(el('summary', '', 'More options'));
    settings.addEventListener('toggle', function () { self.chapterSettingsOpen = settings.open; });
    var settingsBody = el('div', 'oe-settings-body');
    settingsBody.append(button('Recheck edges', function () { self.cache.clear(); self.render(self.state); }, state.busy));
    var key = el('p', 'oe-color-key', 'Red: possible wrong join · Amber: review · Purple: single / cover · Teal: similar edges · Green: confirmed · Gray: inconclusive / independent.');
    settingsBody.append(key);
    settings.append(settingsBody); panel.append(settings);
  };
  // Use the same classification for unopened chapters and the thumbnail filter.
  Editor.chapterAssessment = function (chapter) {
    var entries = chapter.pages.map(function (name, id) { return {id:id, name:name, mode:(chapter.pageLayout || {})[name] || 'auto'}; });
    var reviews = chapter.spreadReviews || {};
    var model = Object.create(Editor.prototype); model.cache = new Map();
    model.callbacks = {
      getReview:function (a,b) { return reviews[JSON.stringify([entries[a].name,entries[b].name])] || ''; },
      getPartner:function (id) {
        var partner = null;
        Object.keys(reviews).forEach(function (key) {
          try { var names = JSON.parse(key), at = names.indexOf(entries[id].name); if (at >= 0 && (reviews[key] === 'join' || reviews[key] === 'confirmed')) { var other = entries.findIndex(function (e) { return e.name === names[1-at]; }); if (other >= 0) partner = other; } } catch (_) {}
        }); return partner;
      }
    };
    return {analysisVersion:M.analysisVersion,complete:false,attentionPages:model.groupModels(entries, {direction:'ltr'}).reduce(function (n,m) { return n+(m.attention?m.group.length:0); },0)};
  };
  Editor.chapterNeedsReview = function (chapter) { return Editor.chapterAssessment(chapter).attentionPages>0; };
  Editor.prototype.render = function (state, scanned) {
    if(this.renamingId!=null){this.renamePending={state:state,scanned:scanned};return;}
    var self = this, C = self.callbacks, generation = ++self.generation;
    var scrollTop = self.container.scrollTop;
    self.rendering = true; self.state = state;
    self.entries = state.entries.map(function (entry) {
      var cached = self.cache.get(entry.id) || {};
      return Object.assign({}, entry, {sample: cached.sample, width: cached.width, height: cached.height});
    });
    var oldGroups = JSON.stringify((self.models || []).map(function (m) { return m.group; }));
    self.models = self.groupModels(self.entries, state);
    var attentionPages = self.models.reduce(function (count, model) { return count + (model.attention ? model.group.length : 0); }, 0);
    self.assessment = {analysisVersion:M.analysisVersion,complete:self.entries.every(function (entry) { var r = self.cache.get(entry.id); return !!(r && (r.sample || r.error)); }), attentionPages:attentionPages};
    self.buildRecommendations();
    self.container.replaceChildren();
    var toolbar = el('div', 'oe-toolbar'), filters = el('div', 'seg-group oe-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', 'Page filter');
    [['all','All pages (' + self.entries.length + ')'],['attention','Needs attention (' + attentionPages + ')']].forEach(function (item) {
      var filter = button(item[1], function () { self.filter = item[0]; self.render(self.state); }, state.busy);
      filter.className = 'btn seg'; filter.setAttribute('aria-pressed', String((self.filter || 'all') === item[0])); filters.append(filter);
    });
    toolbar.append(filters, el('span', 'oe-hint', 'Drag to reorder · Click to preview'));
    var progress = el('span', 'oe-progress'); progress.setAttribute('aria-live', 'polite'); toolbar.append(progress);
    var approveAll=button('Approve all',function(){C.onApproveAll();},state.busy||!self.assessment.complete||!self.models.some(function(model){return model.attention||(model.group.length===2&&model.review!=='confirmed'&&model.review!=='separate');}));
    approveAll.className='oe-approve-all';approveAll.title='Approve the current layout for every page in this chapter';toolbar.append(approveAll);
    var historyButton=button('History',function(){self.historyOpen=!self.historyOpen;self.renderHistory();});
    historyButton.className='oe-history-toggle';historyButton.setAttribute('aria-expanded',String(!!self.historyOpen));historyButton.setAttribute('aria-controls','oe-history');self.historyButton=historyButton;toolbar.append(historyButton);
    self.optionsButton = button('Page options', function () { self.optionsOpen = !self.optionsOpen; self.renderOptions(); }, state.busy);
    self.optionsButton.setAttribute('aria-expanded', String(!!self.optionsOpen)); self.optionsButton.setAttribute('aria-controls', 'oe-page-options'); toolbar.append(self.optionsButton);
    self.container.append(toolbar);
    self.historyPanel=el('section','oe-history');self.historyPanel.id='oe-history';self.historyPanel.setAttribute('aria-label','Chapter edit history');self.container.append(self.historyPanel);self.renderHistory();
    self.inspector = el('div', 'oe-inspector'); self.inspector.id = 'oe-page-options'; self.inspector.setAttribute('role', 'region'); self.inspector.setAttribute('aria-label', 'Selected page options'); self.container.append(self.inspector);
    // Reuse the original responsive import grid instead of another strip layout.
    var gallery = el('div', 'chapter-thumbs oe-spreads');
    var visible = self.models.filter(function (model) { return self.filter !== 'attention' || model.attention; });
    visible.forEach(function (model) {
      var group = model.group, status = model.status, row = el('section', 'oe-spread');
      row.dataset.level = status.level; row.dataset.attention = String(model.attention); row.title = status.text;
      row.classList.toggle('oe-single-card', group.length === 1);
      var heading = el('div', 'oe-spread-head');
      heading.append(el('strong', '', group.length === 2 ? 'Pages ' + (group[0] + 1) + '–' + (group[1] + 1) : 'Page ' + (group[0] + 1)));
      var badgeText = status.level === 'warning' ? 'Check join' : status.level === 'review' ? 'Review' : status.level === 'confirmed' ? 'Confirmed' : status.level === 'match' ? 'Similar edges' : group.length === 1 ? (M.cover(model.displayed[0]) ? 'Cover' : 'Single') : model.review === 'separate' ? 'Independent' : 'Unreviewed';
      heading.append(el('span', 'oe-status', badgeText)); row.append(heading);
      var pages = el('div', 'oe-pages' + (group.length === 1 ? ' oe-single' : ''));
      model.displayed.forEach(function (entry, side) {
        var index = self.entries.indexOf(entry), cell = el('div', 'thumb-cell oe-cell'); cell.dataset.dragId = entry.id;
        var thumb = button('', function () { if (C.onSelect) C.onSelect(entry.id); }, state.busy); thumb.className = 'thumb oe-art'; thumb.dataset.dragId = entry.id;
        thumb.title = entry.name + '\nClick to preview · drag to reorder · Alt + arrow key to move'; thumb.setAttribute('aria-label', 'Preview page ' + (index + 1) + ': ' + entry.name);
        thumb.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown');
        thumb.addEventListener('keydown', function (event) {
          if (event.altKey && /^Arrow(Left|Right|Up|Down)$/.test(event.key) && !state.busy) {
            event.preventDefault(); var delta = /Left|Up/.test(event.key) ? -1 : 1;
            var to = Math.max(0, Math.min(self.entries.length - 1, index + delta)); if (to !== index) C.onMove(index, to);
          }
        });
        var image = el('img'); image.src = C.getUrl(entry); image.alt = entry.name; image.draggable = false; image.loading = 'lazy'; thumb.append(image);
        var caption = el('div', 'oe-caption'), title = button(entry.name,function(){
          self.renamingId=entry.id;
          var input=el('input','oe-rename');input.value=entry.name;input.spellcheck=false;input.setAttribute('aria-label','Rename page '+(index+1));
          var done=false;function finish(save){if(done)return;done=true;self.renamingId=null;var pending=self.renamePending;self.renamePending=null;if(save&&input.value!==entry.name)C.onName(entry.id,input.value);else {if(input.isConnected)input.replaceWith(title);if(pending)self.render(pending.state,pending.scanned);}}
          input.addEventListener('keydown',function(event){if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(event.key==='Enter');}});
          input.addEventListener('blur',function(){finish(true);});title.replaceWith(input);input.focus();input.select();
        },state.busy);title.className='oe-page-title';title.title='Click to rename '+entry.name;title.setAttribute('aria-label','Rename page '+(index+1)+': '+entry.name);
        var role = M.cover(entry) ? 'Cover · single' : M.single(entry) ? 'Single page' : group.length === 2 ? (side ? 'Right' : 'Left') + ' · paired' : 'Unpaired · single';
        caption.append(el('div', 'oe-role', '#' + (index + 1) + ' · ' + role), title);
        var display=el('select','oe-display');display.setAttribute('aria-label','Display for page '+(index+1));display.disabled=state.busy;
        [['auto','Automatic'],['single','Single'],['cover','Cover'],['start','Start spread'],['paired','Pair spread']].forEach(function(item){var option=el('option','',item[1]);option.value=item[0];display.append(option);});
        display.value=entry.mode;display.addEventListener('change',function(){C.onMode(entry.id,display.value);});
        caption.append(display);cell.append(thumb, caption); pages.append(cell);
      });
      row.append(pages);
      if (model.attention) {
        if (model.suggestion) {
          var suggestedPage = self.entries.findIndex(function (p) { return p.id === model.suggestion.partnerId; }) + 1;
          row.append(el('div','oe-match-hint','Compare with page ' + suggestedPage));
        }
        var actions = el('div', 'oe-review-actions');
        actions.append(button(self.inlineReviewId != null && model.logical.some(function(p){return p.id===self.inlineReviewId;}) ? 'Hide matches' : 'Fix', function () {
          var selected = model.suggestion ? model.suggestion.anchorId : model.logical[0].id;
          var open = self.inlineReviewId != null && model.logical.some(function(p){return p.id===self.inlineReviewId;});
          self.inlineReviewId = open ? null : selected;
          if (C.onSelect) C.onSelect(selected);
          self.render(self.state);
        }, state.busy));
        var approve = button('Approve', function () {
          if (group.length === 2) C.onReview(model.logical[0].id, model.logical[1].id, 'confirmed');
          else C.onMode(model.logical[0].id, 'single');
        }, state.busy || !!model.brokenPartner || model.logical.some(function(entry){var record=self.cache.get(entry.id);return !record||(!record.sample&&!record.error);}));
        approve.title = model.brokenPartner ? 'Use Fix to restore or clear the previous pairing first' : group.length === 2 ? 'Confirm these pages belong together in this order' : 'Confirm this page should be displayed alone';
        actions.append(approve); row.append(actions);
        if (self.inlineReviewId != null && model.logical.some(function(p){return p.id===self.inlineReviewId;})) self.renderRecommendations(row,self.entries.find(function(p){return p.id===self.inlineReviewId;}),model);
      }
      gallery.append(row);
    });
    if (!visible.length) gallery.append(el('p', 'oe-empty', 'No pages need attention. Choose All pages to see the complete chapter.'));
    self.container.append(gallery); self.select(state.selectedId); self.renderOptions(); self.rendering = false;
    self.container.scrollTop = scrollTop;
    if (C.onAssessment) C.onAssessment(self.assessment);
    if (scanned && oldGroups !== JSON.stringify(self.models.map(function (m) { return m.group; })) && C.onLayout) C.onLayout();
    function refreshAfterScan() {
      if (generation !== self.generation) return;
      if (self.drag) { self.scanPending = true; return; }
      if (self.container.contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName)) {
        self.container.addEventListener('focusout', function () { setTimeout(function () { if (generation === self.generation) self.render(self.state, true); }, 0); }, {once: true});
      } else self.render(self.state, true);
    }
    if (!scanned && self.entries.some(function (entry) { return !self.cache.has(entry.id); })) {
      progress.textContent = 'Checking edges…';
      var index = 0;
      async function worker() { while (index < state.entries.length && generation === self.generation) await self.load(state.entries[index++]); }
      Promise.all([worker(), worker(), worker(), worker()]).then(refreshAfterScan);
    } else if (!scanned && self.entries.some(function (entry) { var record = self.cache.get(entry.id); return record && !record.sample && !record.error; })) {
      progress.textContent = 'Checking edges…'; Promise.all(self.entries.map(function (entry) { return self.load(entry); })).then(refreshAfterScan);
    }
  };
  Editor.prototype.renderHistory=function(){
    var self=this,panel=self.historyPanel,C=self.callbacks;if(!panel)return;panel.hidden=!self.historyOpen;
    self.historyButton.setAttribute('aria-expanded',String(!!self.historyOpen));if(!self.historyOpen)return;panel.replaceChildren();
    var data=C.getHistory?C.getHistory():{records:[],current:{pages:[],reviews:[]}};
    var head=el('div','oe-history-head');head.append(el('strong','','Chapter history'));
    var file=el('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
    file.addEventListener('change',async function(){var chosen=file.files&&file.files[0];if(!chosen)return;try{await C.onImportHistory(await chosen.text());self.renderHistory();}catch(error){var note=el('p','oe-history-error',error.message||String(error));note.setAttribute('role','alert');panel.append(note);}});
    var backups=el('div','oe-history-sides');backups.append(button('Import JSON',function(){file.click();},self.state.busy),button('Export JSON',function(){if(C.onExportHistory)C.onExportHistory();},!data.records.length));head.append(backups,file);panel.append(head);
    panel.append(el('p','oe-history-backup',data.error?'Backup failed: '+data.error:data.path?'Automatic backup: '+data.path:'Saved in this browser. Export JSON to keep a file backup.'));
    if(data.error){var retry=button('Retry backup',async function(){try{await C.onRetryHistory();self.renderHistory();}catch(error){self.renderHistory();}});retry.className='oe-history-retry';panel.append(retry);}
    var body=el('div','oe-history-body'),list=el('div','oe-history-list');list.setAttribute('aria-label','Change history');
    var records=data.records.slice().reverse();
    if(!records.length){panel.append(el('p','','Your changes will appear here.'));return;}
    if(!records.some(function(r){return r.id===self.historyRecordId;}))self.historyRecordId=records[0].id;
    records.forEach(function(record){var item=button('',function(){self.historyRecordId=record.id;self.historySide=record.kind==='change'?'undo':'after';self.renderHistory();});item.className='oe-history-item';item.setAttribute('aria-pressed',String(self.historyRecordId===record.id));item.append(el('span','',record.label),el('small','',new Date(record.time).toLocaleString()));list.append(item);});
    var record=records.find(function(r){return r.id===self.historyRecordId;}),detail=el('div','oe-history-detail');
    detail.append(el('strong','',record.label));var edits=ChapterHistory.changes(record.before,record.after),editList=el('ul','oe-history-diff');
    edits.forEach(function(text){editList.append(el('li','',text));});if(edits.length)detail.append(el('p','','Changes in this step'),editList);
    var side=self.historySide||(record.kind==='change'?'undo':'after'),sides=el('div','oe-history-sides');[['undo','Only this change'],['before','Before this change'],['after','After this change']].forEach(function(item){var b=button(item[1],function(){self.historySide=item[0];self.renderHistory();});b.setAttribute('aria-pressed',String(side===item[0]));sides.append(b);});detail.append(sides);
    var undone=side==='undo'?ChapterHistory.undo(data.current,record.before,record.after):null,target=undone?undone.state:record[side],diff=ChapterHistory.changes(data.current,target),compatible=ChapterHistory.compatible(data.current,target);
    detail.append(el('strong','','Restore preview'));var preview=el('ul','oe-history-diff');diff.forEach(function(text){preview.append(el('li','',text));});detail.append(preview);
    if(!compatible)detail.append(el('p','','This version uses a different set of pages. Re-add the missing artwork before restoring it.'));
    else if(undone&&undone.problems.length){undone.problems.forEach(function(text){detail.append(el('p','oe-history-error',text));});detail.append(el('p','','Choose Before or After to preview a full version instead.'));}
    else if(!diff.length)detail.append(el('p','','This version matches the current chapter.'));
    detail.append(el('p','oe-history-help',side==='undo'?'Undo only this selected step and keep other edits. Apply order or Save changes commits it.':'Restoring replaces the current staged order, filenames and display settings with this version. Apply order or Save changes commits it; Publish to website updates readers.'));
    detail.append(button(side==='undo'?'Undo selected change':'Restore this version',function(){C.onRestoreHistory(record.id,side);},!compatible||!diff.length||self.state.busy||!!(undone&&undone.problems.length)));
    var order=el('details'),summary=el('summary','','Page order in this version'),pages=el('ol');target.pages.forEach(function(p){pages.append(el('li','',p.name+' · '+p.mode));});order.append(summary,pages);detail.append(order);
    body.append(list,detail);panel.append(body);
  };
  root.OrderEditor = Editor;
})(typeof globalThis !== 'undefined' ? globalThis : this);
