(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StorageSetup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function text(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function provider(value) {
    return ['r2', 'aws', 'custom'].includes(value) ? value : 'r2';
  }

  function publicUrl(value) {
    if (!value) return '';
    try {
      var url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
      return url.href.replace(/\/+$/, '');
    } catch (_) {
      return '';
    }
  }

  function endpoint(kind, address, region) {
    if (kind === 'r2') return /^[a-f0-9]{32}$/i.test(address) ? 'https://' + address.toLowerCase() + '.r2.cloudflarestorage.com' : '';
    if (kind === 'aws') {
      if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d$/.test(region)) return '';
      return 'https://s3.' + region + (region.startsWith('cn-') ? '.amazonaws.com.cn' : '.amazonaws.com');
    }
    return publicUrl(address);
  }

  function requestAllowed(base, target) {
    if (!base) return false;
    try {
      var root = new URL(base), url = new URL(target);
      return url.protocol === 'https:' && !url.username && !url.password &&
        url.origin === root.origin && url.pathname.startsWith(root.pathname.replace(/\/$/, '') + '/');
    } catch (_) {
      return false;
    }
  }

  function ready(config) {
    var bucket = config.bucket || '';
    return Boolean(config.endpoint && /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) &&
      !bucket.includes('..') && config.keyId && config.secret &&
      (config.provider === 'r2' || /^[a-z0-9-]{1,64}$/.test(config.region)));
  }

  function parse(source) {
    var data;
    try { data = JSON.parse(source); }
    catch (_) { throw new Error('Choose a valid Manga Uploader setup JSON file.'); }
    if (!data || data._type !== 'manga-chapter-builder-cfg' || data._version !== 1) {
      throw new Error('This is not a supported Manga Uploader setup file.');
    }
    if (data.provider && !['r2', 'aws', 'custom'].includes(data.provider)) throw new Error('This setup uses an unknown storage provider.');
    var kind = provider(data.provider || (data.endpoint && !data.account ? 'custom' : 'r2'));
    var address = kind === 'r2' ? text(data.account) : kind === 'custom' ? text(data.endpoint) : '';
    var region = kind === 'r2' ? 'auto' : text(data.region);
    var base = typeof data.base === 'string' ? data.base.trim().replace(/^\/+|\/+$/g, '') : 'manga';
    if (base.split('/').some(function (part) { return part === '.' || part === '..' || /[%?#\\\x00-\x1f]/.test(part); })) {
      throw new Error('This setup file has an invalid storage folder.');
    }
    if (address && kind !== 'aws' && !endpoint(kind, address, region)) throw new Error('This setup file has an invalid account ID or HTTPS endpoint.');
    if (data.publicUrl && !publicUrl(text(data.publicUrl))) throw new Error('This setup file has an invalid public HTTPS URL.');
    return {
      provider: kind, address: address, region: region, endpoint: endpoint(kind, address, region),
      bucket: text(data.bucket), keyId: text(data.keyId), secret: text(data.secret), publicUrl: publicUrl(text(data.publicUrl)),
      base: base ? base + '/' : '',
      delay: Number.isFinite(data.delay) ? Math.min(60000, Math.max(0, data.delay)) : 0,
      skip: data.skip !== false, series: text(data.series), pageNums: data.pageNums !== false
    };
  }

  return {provider: provider, endpoint: endpoint, publicUrl: publicUrl, ready: ready, requestAllowed: requestAllowed, parse: parse};
});
