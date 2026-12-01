/**
 * Fotos de miembros "Conócenos" — Google Apps Script
 *
 * Sirve las fotos de la carpeta de Google Drive "Fotos miembros" y las
 * biografías de la hoja "Biografía web miembros" a la página conocenos.html,
 * sin tener que hacer públicas ni la carpeta ni la hoja. El nombre de cada
 * persona se saca del nombre del archivo (la página lo limpia: quita la
 * extensión, "(1)", "(2)", números sueltos, etc.) y se cruza con la columna
 * "Nombre" de la hoja.
 *
 * Instalación (una sola vez, con una cuenta que tenga acceso a la carpeta):
 *   1. Ir a https://script.google.com → "Nuevo proyecto".
 *   2. Pegar este archivo completo en Code.gs y guardar.
 *   3. Implementar → Nueva implementación → tipo "Aplicación web".
 *        - Ejecutar como: Yo
 *        - Quién tiene acceso: Cualquier usuario
 *   4. Autorizar los permisos que pide (Drive, Hojas de cálculo y
 *      conexiones externas).
 *   5. Copiar la URL que termina en /exec y pegarla en MEMBERS_API_URL
 *      dentro de conocenos.js.
 *
 * Si se edita este código, hay que hacer "Gestionar implementaciones →
 * Editar → Nueva versión" para que la URL /exec use los cambios.
 *
 * Endpoints:
 *   GET /exec               → { imagenes:   [{ id, nombre, descripcion }],
 *                               biografias: [{ nombre, institucion, biografia, enlaces: [url] }] }
 *   GET /exec?id=XXXX&w=600 → { id, mime, data }   (data = imagen en base64)
 *
 * Solo entrega archivos que estén dentro de FOLDER_ID; cualquier otro id
 * devuelve error, así que no expone el resto del Drive.
 */

const FOLDER_ID = '1-dGD6AUM6I6dYeebf-UyfVkTijdlyiKD';               // carpeta "Fotos miembros"
const BIOS_SHEET_ID = '1MNsIxuclU-EW8RFLvojBvLNxEiLhPXdSai1xEk0oF5I';   // hoja "Biografía web miembros"
const DEFAULT_WIDTH = 1400;           // ancho por defecto de las fotos servidas (px)
const MIN_WIDTH = 100;
const MAX_WIDTH = 1600;
const MAX_ORIGINAL_BYTES = 8 * 1024 * 1024;

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    return json_(params.id ? getImage_(params.id, params.w) : listImages_());
  } catch (err) {
    return json_({ error: String(err && err.message || err) });
  }
}

function listImages_() {
  const out = { imagenes: listFolderImages_(), biografias: [] };
  try {
    out.biografias = listBios_();
  } catch (err) {
    // Si la hoja falla, igual se muestran las fotos (el error queda visible en la respuesta).
    out.biografiasError = String(err && err.message || err);
  }
  return out;
}

/**
 * Lee la hoja "Biografía web miembros" (primera pestaña).
 * Busca la fila de encabezados (la que tiene "Nombre") y toma las columnas
 * Nombre / Institución / Biografía / Enlaces por su título, así que se pueden
 * agregar filas o mover columnas sin romper nada.
 */
function listBios_() {
  const rows = SpreadsheetApp.openById(BIOS_SHEET_ID).getSheets()[0]
    .getDataRange().getDisplayValues();

  const norm = s => String(s).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').trim();
  const headerIdx = rows.findIndex(r => r.some(c => norm(c) === 'nombre'));
  if (headerIdx < 0) return [];

  const header = rows[headerIdx].map(norm);
  const col = prefix => header.findIndex(h => h.indexOf(prefix) === 0);
  const cName = col('nombre');
  const cInst = col('institucion');
  const cBio = col('biografia');
  const cLinks = col('enlace');
  const get = (r, c) => (c >= 0 ? String(r[c] || '').trim() : '');

  return rows.slice(headerIdx + 1)
    .filter(r => get(r, cName))
    .map(r => ({
      nombre: get(r, cName),
      institucion: get(r, cInst),
      biografia: get(r, cBio),
      enlaces: (get(r, cLinks).match(/(https?:\/\/|www\.)[^\s,;]+/gi) || [])
        .map(u => (/^www\./i.test(u) ? 'https://' + u : u)),
    }));
}

function listFolderImages_() {
  const files = DriveApp.getFolderById(FOLDER_ID).getFiles();
  const out = [];
  while (files.hasNext()) {
    const f = files.next();
    if (f.getMimeType().indexOf('image/') !== 0) continue;
    out.push({
      id: f.getId(),
      nombre: f.getName(),
      descripcion: f.getDescription() || '',
    });
  }
  out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  return out;
}

function getImage_(id, width) {
  const file = DriveApp.getFileById(id);
  if (!isInFolder_(file)) throw new Error('Archivo no permitido');

  const w = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Number(width) || DEFAULT_WIDTH));
  const blob = resizedBlob_(id, w) || originalBlob_(file);
  return {
    id: id,
    mime: blob.getContentType(),
    data: Utilities.base64Encode(blob.getBytes()),
  };
}

/** Versión redimensionada (y convertida a JPEG si era HEIC, etc.). */
function resizedBlob_(id, width) {
  try {
    const res = UrlFetchApp.fetch(
      'https://drive.google.com/thumbnail?id=' + id + '&sz=w' + width,
      {
        headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
        muteHttpExceptions: true,
      }
    );
    const type = String(res.getHeaders()['Content-Type'] || '');
    if (res.getResponseCode() === 200 && type.indexOf('image/') === 0) {
      return res.getBlob();
    }
  } catch (err) {
    // se usa el original
  }
  return null;
}

function originalBlob_(file) {
  if (file.getSize() > MAX_ORIGINAL_BYTES) throw new Error('Imagen demasiado grande');
  return file.getBlob();
}

function isInFolder_(file) {
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === FOLDER_ID) return true;
  }
  return false;
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
