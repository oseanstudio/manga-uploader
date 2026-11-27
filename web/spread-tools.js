(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MangaLayout = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var MODES = ['auto', 'cover', 'single', 'paired', 'start'];
  // Shared by the original import grid and the staged chapter editor.
  function move(pages, from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= pages.length) return null;
    to = Math.max(0, Math.min(pages.length - 1, to));
    if (from === to) return null;
    var moved = pages.splice(from, 1)[0]; pages.splice(to, 0, moved); return moved;
  }
  function mode(page) { return MODES.indexOf(page.mode) >= 0 ? page.mode : 'auto'; }
  function cover(page) { return mode(page) === 'cover' || (mode(page) === 'auto' && /(^|[\/_-])cover([-_.]|$)/i.test(page.name || '')); }
  function single(page) {
    var m = mode(page);
    return cover(page) || m === 'single' || (m === 'auto' && page.width > 0 && page.height > 0 && page.width >= page.height);
  }
  // Logical reading order stays unchanged. RTL only changes the visual sides.
  function groups(pages) {
    var out = [], i = 0;
    while (i < pages.length) {
      if (single(pages[i])) { out.push([i++]); continue; }
      if (i + 1 < pages.length && !single(pages[i + 1]) && mode(pages[i + 1]) !== 'start') {
        out.push([i, i + 1]); i += 2;
      } else out.push([i++]);
    }
    return out;
  }
  function visual(group, direction) { return direction === 'rtl' && group.length === 2 ? group.slice().reverse() : group.slice(); }
  // Stage a proposed join around its selected page. Other pages retain their
  // relative order, and a new-spread boundary makes the chosen pair explicit.
  function pair(pages, anchorId, partnerId, placement) {
    var anchor = pages.find(function (p) { return p.id === anchorId; });
    var partner = pages.find(function (p) { return p.id === partnerId; });
    if (!anchor || !partner || anchor === partner || single(anchor) || single(partner) || (placement !== 'before' && placement !== 'after')) return null;
    pages.splice(pages.indexOf(partner), 1);
    pages.splice(pages.indexOf(anchor) + (placement === 'after' ? 1 : 0), 0, partner);
    var first = placement === 'after' ? anchor : partner, second = placement === 'after' ? partner : anchor;
    first.mode = 'start'; second.mode = 'paired';
    return {first:first, second:second};
  }
  // Compare the trimmed edge and the artwork across the inner 15% of each page.
  // White/flat edges deliberately remain inconclusive, even with nearby ink.
  function sample(data, width, height) {
    function edge(right) {
      var rows = [], context = [], active = 0, variation = 0, previous = null;
      var band = Math.max(1, Math.min(width, Math.round(width * 0.035)));
      var contextBand = Math.min(width, Math.max(band + 1, Math.round(width * 0.15)));
      for (var y = 0; y < height; y++) {
        var row = [0, 0, 0];
        for (var x = 0; x < band; x++) {
          var at = (y * width + (right ? width - 1 - x : x)) * 4;
          var alpha = data[at + 3] / 255;
          for (var c = 0; c < 3; c++) row[c] += (data[at + c] * alpha + 255 * (1 - alpha)) / (255 * band);
        }
        if (Math.min.apply(null, row) < 0.9) active++;
        if (previous) variation += Math.abs(row[0] - previous[0]) + Math.abs(row[1] - previous[1]) + Math.abs(row[2] - previous[2]);
        previous = row; rows.push(row);
        var nearby = [0,0,0];
        for (var depth = band; depth < contextBand; depth++) {
          var pixel = (y * width + (right ? width - 1 - depth : depth)) * 4;
          var opacity = data[pixel + 3] / 255;
          for (var channel = 0; channel < 3; channel++) nearby[channel] += (data[pixel + channel] * opacity + 255 * (1 - opacity)) / (255 * (contextBand - band));
        }
        context.push(contextBand > band ? nearby : row.slice());
      }
      return {rows: rows, context:context, ink: active / height, variation: variation / Math.max(1, height - 1) / 3};
    }
    return {left: edge(false), right: edge(true)};
  }
  function seam(left, right) {
    if (!left || !right) return {score: 0, informative: false};
    var a = left.right, b = right.left, n = Math.min(a.rows.length, b.rows.length);
    var error = 0, gradient = 0, ink = 0, nearbyError = 0, nearbyGradient = 0;
    for (var i = 0; i < n; i++) {
      for (var c = 0; c < 3; c++) {
        error += Math.abs(a.rows[i][c] - b.rows[i][c]);
        if (i) gradient += Math.abs((a.rows[i][c] - a.rows[i - 1][c]) - (b.rows[i][c] - b.rows[i - 1][c]));
        if (a.context && b.context) {
          nearbyError += Math.abs(a.context[i][c] - b.context[i][c]);
          if (i) nearbyGradient += Math.abs((a.context[i][c] - a.context[i-1][c]) - (b.context[i][c] - b.context[i-1][c]));
        }
      }
      var ai = Math.min.apply(null, a.rows[i]) < 0.9;
      var bi = Math.min.apply(null, b.rows[i]) < 0.9;
      if (ai !== bi) ink++;
    }
    var score = Math.max(0, 1 - (error / (n * 3) * 1.3 + gradient / (Math.max(1, n - 1) * 3) * 1.7 + ink / n * 0.25));
    if (a.context && b.context) score = score * 0.8 + Math.max(0, 1 - (nearbyError / (n * 3) * 1.3 + nearbyGradient / (Math.max(1, n - 1) * 3) * 1.7)) * 0.2;
    return {score: score, informative: a.ink > 0.05 && b.ink > 0.05 && Math.min(a.variation, b.variation) > 0.008};
  }
  // Panel art may cross the seam in only part of a page. Compare smoothed
  // contours in overlapping windows as well as across the whole page.
  function joinEvidence(left, right) {
    var exact = seam(left,right);
    if (!left || !right) return {score:0,informative:false,exact:exact};
    function signals(edge) {
      if (edge.signals) return edge.signals;
      return edge.signals = [edge.rows,edge.context || edge.rows].map(function (rows) {
        return rows.map(function (_,i) { var sum=0,count=0; for(var k=Math.max(0,i-2);k<=Math.min(rows.length-1,i+2);k++){sum+=(rows[k][0]+rows[k][1]+rows[k][2])/3;count++;}return sum/count; });
      });
    }
    function compare(a,b,start,size) {
      var ma=0,mb=0,va=0,vb=0,cov=0,error=0;
      for(var i=start;i<start+size;i++){ma+=a[i];mb+=b[i];}ma/=size;mb/=size;
      for(var j=start;j<start+size;j++){va+=Math.pow(a[j]-ma,2);vb+=Math.pow(b[j]-mb,2);cov+=(a[j]-ma)*(b[j]-mb);error+=Math.abs(a[j]-b[j]);}
      return {score:Math.max(0,cov/Math.max(1e-9,Math.sqrt(va*vb)))*0.65+Math.max(0,1-error/size*2)*0.35,informative:Math.min(va,vb)/size>0.0008};
    }
    var a=signals(left.right),b=signals(right.left),best={score:0,informative:false};
    for(var channel=0;channel<a.length;channel++){
      var n=Math.min(a[channel].length,b[channel].length);if(!n)continue;
      var whole=compare(a[channel],b[channel],0,n),local=0,usable=0,size=Math.min(64,n),step=Math.max(1,Math.floor(size/2));
      for(var at=0;at+size<=n;at+=step){var window=compare(a[channel],b[channel],at,size);if(window.informative){usable++;local=Math.max(local,window.score);}}
      var candidate={score:whole.score*0.6+local*0.4,informative:whole.informative||usable>0};
      if(candidate.informative&&(!best.informative||candidate.score>best.score))best=candidate;
    }
    return {score:exact.informative||best.informative ? exact.score*0.35+best.score*0.65 : 0,informative:exact.informative||best.informative,exact:exact};
  }
  // Scores measure image similarity, not a probability of correct print order.
  // Search both sides in chapter reading order, while respecting approved work.
  function recommend(anchor, candidates, options) {
    options = options || {};
    var blocked = options.blocked || {}, locked = options.locked || {}, hits = [];
    if (!anchor || !anchor.sample || single(anchor) || blocked[anchor.id]) return hits;
    (candidates || []).forEach(function (candidate) {
      if (candidate.id === anchor.id || !candidate.sample || single(candidate) || blocked[candidate.id]) return;
      if ((locked[anchor.id] != null && locked[anchor.id] !== candidate.id) || (locked[candidate.id] != null && locked[candidate.id] !== anchor.id)) return;
      ['after','before'].forEach(function (placement) {
        var logical = placement === 'after' ? [anchor,candidate] : [candidate,anchor];
        var displayed = options.direction === 'rtl' ? logical.slice().reverse() : logical;
        var check = joinEvidence(displayed[0].sample, displayed[1].sample);
        if (!check.informative || check.score < 0.35) return;
        hits.push({anchorId:anchor.id, partnerId:candidate.id, placement:placement, firstId:logical[0].id, secondId:logical[1].id, score:check.score,exact:check.exact});
      });
    });
    hits.sort(function (a,b) { return b.score - a.score || String(a.partnerId).localeCompare(String(b.partnerId),undefined,{numeric:true}) || a.placement.localeCompare(b.placement); });
    var best = hits[0], margin = best ? best.score - (hits[1] ? hits[1].score : 0) : 0;
    return hits.filter(function (hit) { return hit.score >= best.score - 0.1; }).slice(0,2).map(function (hit,index) {
      hit.ambiguous = index === 0 && margin < 0.07;
      hit.strength = index === 0 && hit.score >= 0.9 && hit.exact.informative && hit.exact.score>=0.9 && margin >= 0.07 ? 'strong' : hit.score>=0.72 ? 'possible' : 'weak';
      return hit;
    });
  }
  function assess(left, right, candidates) {
    var current = seam(left.sample, right.sample);
    var reverse = seam(right.sample, left.sample);
    if (!current.informative && reverse.informative && reverse.score > 0.92) return {level: 'warning', text: 'Pages may be reversed · the opposite edges look continuous', reversed: true};
    if (!current.informative) return {level: 'unknown', text: 'Edge check inconclusive · inspect the artwork'};
    var best = null;
    (candidates || []).forEach(function (candidate) {
      if (candidate.id === left.id || candidate.id === right.id || !candidate.sample || single(candidate)) return;
      var check = seam(left.sample, candidate.sample);
      if (check.informative && check.score > (best ? best.score : 0)) best = {id: candidate.id, name: candidate.name, score: check.score};
    });
    if (best && best.score > 0.84 && best.score - current.score > 0.16) {
      return {level: 'warning', text: 'Possible wrong partner · ' + best.name + ' has a closer edge', suggested: best.id};
    }
    if (reverse.informative && reverse.score > 0.84 && reverse.score - current.score > 0.16) {
      return {level: 'warning', text: 'Pages may be reversed · swapped edges look closer', reversed: true};
    }
    if (current.score < 0.56) return {level: 'warning', text: 'Possible edge mismatch · check the center seam'};
    if (current.score < 0.84) return {level: 'review', text: 'Check the center seam · edges differ'};
    return {level: 'match', text: 'Edges look continuous · visual review still recommended'};
  }
  return {analysisVersion:3, move: move, pair:pair, mode: mode, cover: cover, single: single, groups: groups, visual: visual, sample: sample, seam: seam, joinEvidence:joinEvidence, assess: assess, recommend:recommend};
});
