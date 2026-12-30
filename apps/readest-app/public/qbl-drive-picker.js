/* QBL-OS: "Agregar desde mi Drive". See qbl-drive-picker.html. */
(function () {
  'use strict';
  var CONFIG_KEY = 'qbl_drive_picker_config';
  var PICKED_KEY = 'qbl_drive_picked';
  var TOKEN_KEY = 'gdrive_web_token';
  var CONFIG_MAX_AGE_MS = 30 * 60 * 1000;

  // Book formats as Google Drive labels them, for the "Mi Drive" view. Folders
  // stay visible so the reader can walk to the right one.
  var BOOK_MIME_TYPES = [
    'application/epub+zip',
    'application/pdf',
    'application/x-mobipocket-ebook',
    'application/vnd.amazon.ebook',
    'application/vnd.amazon.mobi8-ebook',
    'application/x-mobi8-ebook',
    'application/vnd.comicbook+zip',
    'application/x-cbz',
    'application/zip',
    'application/x-zip-compressed',
    'application/x-fictionbook+xml',
    'text/xml',
    'application/xml',
    'text/plain',
    'text/markdown',
    'text/x-markdown',
    'text/html',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/rtf',
    'text/rtf',
    'audio/mp4',
    'audio/x-m4b',
    'application/octet-stream',
  ].join(',');

  var statusEl = document.getElementById('qbl-status');
  var backEl = document.getElementById('qbl-back');

  function read(key) {
    try {
      return JSON.parse(window.sessionStorage.getItem(key) || 'null');
    } catch (e) {
      return null;
    }
  }

  function safePath(path) {
    return typeof path === 'string' && path.charAt(0) === '/' && path.charAt(1) !== '/'
      ? path
      : null;
  }

  var config = read(CONFIG_KEY);
  var returnPath = (config && safePath(config.returnPath)) || './library';
  backEl.setAttribute('href', returnPath);

  function goBack() {
    window.sessionStorage.removeItem(CONFIG_KEY);
    window.location.replace(returnPath);
  }

  function fail(text) {
    statusEl.textContent = text;
  }

  var token = read(TOKEN_KEY);
  if (!config || Date.now() - Number(config.createdAt) > CONFIG_MAX_AGE_MS) {
    fail('Abre esta página desde tu biblioteca, con el botón «Agregar desde mi Drive».');
    return;
  }
  if (!token || !token.accessToken || Date.now() >= Number(token.expiresAt)) {
    fail('Tu sesión de Google Drive terminó. Vuelve a la biblioteca y conecta Google Drive de nuevo.');
    return;
  }

  function onPicked(data) {
    var picker = window.google.picker;
    var action = data[picker.Response.ACTION];
    if (action === picker.Action.PICKED) {
      var docs = (data[picker.Response.DOCUMENTS] || []).map(function (d) {
        return {
          id: d[picker.Document.ID],
          name: d[picker.Document.NAME],
          mimeType: d[picker.Document.MIME_TYPE],
        };
      });
      window.sessionStorage.setItem(PICKED_KEY, JSON.stringify({ docs: docs, at: Date.now() }));
      statusEl.textContent = 'Volviendo a tu biblioteca…';
      goBack();
    } else if (action === picker.Action.CANCEL) {
      goBack();
    }
  }

  function label(view, text) {
    try {
      if (typeof view.setLabel === 'function') view.setLabel(text);
    } catch (e) {
      /* older picker builds have no labels */
    }
    return view;
  }

  function showPicker() {
    var picker = window.google.picker;
    var builder = new picker.PickerBuilder()
      .setAppId(String(config.appId))
      .setOAuthToken(token.accessToken)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setLocale(config.lang || 'es')
      .setTitle('Elige los libros que quieres agregar')
      .setOrigin(window.location.protocol + '//' + window.location.host)
      .setCallback(onPicked);
    if (config.developerKey) builder.setDeveloperKey(config.developerKey);

    if (config.booksFolderId) {
      builder.addView(
        label(
          new picker.DocsView(picker.ViewId.DOCS)
            .setParent(config.booksFolderId)
            .setMode(picker.DocsViewMode.LIST),
          'Carpeta ' + (config.booksFolderName || 'Libros'),
        ),
      );
    }
    builder.addView(
      label(
        new picker.DocsView(picker.ViewId.DOCS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(false)
          .setMimeTypes(BOOK_MIME_TYPES)
          .setMode(picker.DocsViewMode.LIST),
        'Mi Drive',
      ),
    );
    builder.build().setVisible(true);
    statusEl.textContent = 'Elige uno o varios libros en la ventana de Google.';
  }

  var script = document.createElement('script');
  script.src = 'https://apis.google.com/js/api.js';
  script.async = true;
  script.onload = function () {
    window.gapi.load('picker', { callback: showPicker });
  };
  script.onerror = function () {
    fail('No pudimos abrir Google Drive. Revisa tu conexión e inténtalo de nuevo.');
  };
  document.head.appendChild(script);
})();
