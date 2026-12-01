const API = "data/organizations.json";
const NEWS_URL =
"https://opensheet.elk.sh/1SCBaht6OcwNptYAcOvwzP6srdEnBP26hJ9zJZX2bMEs/Hoja1";

/* ---------------------------------------------------
   Header state on scroll
--------------------------------------------------- */
const header = document.getElementById('siteHeader');
const onScroll = () => {
  header.classList.toggle('is-scrolled', window.scrollY > 40);
};
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* Mobile  menu */
const navToggle = document.getElementById('navToggle');
const siteNav = document.getElementById('siteNav');
const navOverlay = document.getElementById('navOverlay');

function closeNav(){
  siteNav.classList.remove('is-open');
  navOverlay.classList.remove('is-open');
  navToggle.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('nav-locked');
}
function openNav(){
  siteNav.classList.add('is-open');
  navOverlay.classList.add('is-open');
  navToggle.setAttribute('aria-expanded', 'true');
  document.body.classList.add('nav-locked');
}
if (navToggle && siteNav && navOverlay){
  navToggle.addEventListener('click', () => {
    siteNav.classList.contains('is-open') ? closeNav() : openNav();
  });
  navOverlay.addEventListener('click', closeNav);
  siteNav.querySelectorAll('a').forEach(a => a.addEventListener('click', closeNav));
}

/* ---------------------------------------------------
   Miembros (carpeta "Fotos miembros" de Google Drive)
   Las fotos se sirven a través de un Google Apps Script
   (ver apps-script/miembros.gs). Pega aquí la URL /exec
   de la implementación.
   - Nombre: se saca del nombre del archivo, limpiando
     extensión, "(1)", números, guiones bajos, etc.
   - Si hay dos fotos de la misma persona, se usa la primera.
   - Orden: alfabético por nombre.
   - Al apretar la foto se abre la biografía (ver más abajo).
--------------------------------------------------- */
const MEMBERS_API_URL = "https://script.google.com/macros/s/AKfycbz0c-0umfJdpCx2gxh86foNKiAbx2MuaBAeciwcunxC2OoAZRazGIz8pbGarr4J5K0/exec";
const MEMBERS_PHOTO_WIDTH = 600;
const MEMBERS_CONCURRENCY = 4;

const membersGrid = document.getElementById('membersGrid');
const membersStatus = document.getElementById('membersStatus');

const NAME_JUNK_WORDS = /\b(copia|copy|foto|img|image|imagen|perfil|final|editada|recortada|whatsapp)\b/gi;
const NAME_PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'van', 'von', 'da', 'do', 'dos']);

/** "Paúl Gómez (2).jpeg" → "Paúl Gómez"; "valeria_leon 01.JPG" → "Valeria Leon" */
function nameFromFilename(filename){
  let s = String(filename || '');
  s = s.replace(/\.[a-z0-9]{2,5}$/i, '');        // extensión
  s = s.replace(/[([{][^)\]}]*[)\]}]/g, ' ');     // "(1)", "[2]", "(copia)"
  s = s.replace(/[_+]+/g, ' ');                    // guiones bajos
  s = s.replace(/\d+/g, ' ');                      // números sueltos
  s = s.replace(NAME_JUNK_WORDS, ' ');
  s = s.replace(/(^|\s)[-.,]+|[-.,]+(?=\s|$)/g, ' '); // guiones/puntos sueltos (deja "Hidalgo-Ruz")
  s = s.replace(/\s+/g, ' ').trim();

  return s.split(' ').map((word, i) => {
    const isAllLower = word === word.toLowerCase();
    const isAllUpper = word === word.toUpperCase();
    if (!isAllLower && !isAllUpper) return word;        // respeta "McDonald", "Zúñiga"
    const lower = word.toLowerCase();
    if (i > 0 && NAME_PARTICLES.has(lower)) return lower;
    return lower.replace(/(^|-)(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
  }).join(' ');
}

function nameKey(name){
  return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function initials(name){
  return (name || '')
    .trim()
    .split(/\s+/)
    .filter(word => !NAME_PARTICLES.has(word.toLowerCase()) && !/^\p{L}\.?$/u.test(word))  // sin "de", "J."
    .filter((word, i, words) => i === 0 || i === words.length - 1)                          // nombre + último apellido
    .map(word => word[0])
    .join('')
    .toUpperCase();
}

function buildAvatarFallback(name){
  const div = document.createElement('div');
  div.className = 'member-avatar-fallback';
  div.textContent = initials(name);
  return div;
}

/* ---------------------------------------------------
   Biografías (hoja "Biografía web miembros")
   El Apps Script entrega las filas; aquí se cruzan con
   las fotos por nombre. Basta con que coincidan las
   palabras del nombre del archivo: "Paúl Gómez.jpg" ↔
   "Paúl Gómez-Canchong", "Leyla Miranda" ↔ "Leyla Miranda Olivos".
--------------------------------------------------- */
const LINK_LABELS = {
  'linkedin.com': 'LinkedIn',
  'orcid.org': 'ORCID',
  'researchgate.net': 'ResearchGate',
  'oceanexpert.org': 'OceanExpert',
  'scholar.google.com': 'Google Scholar',
  'instagram.com': 'Instagram',
  'x.com': 'X',
  'twitter.com': 'X',
  'facebook.com': 'Facebook',
  'youtube.com': 'YouTube',
};

function nameTokens(name){
  return nameKey(name || '')
    .split(/[\s-]+/)
    .filter(t => t && !NAME_PARTICLES.has(t));
}

/** Devuelve la biografía cuyo nombre contiene todas las palabras del otro (la más parecida). */
function findBio(memberName, bios, used){
  const a = nameTokens(memberName);
  let best = null;
  let bestScore = 0;
  bios.forEach(bio => {
    if (used.has(bio)) return;
    const b = nameTokens(bio.nombre);
    const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
    if (!shorter.length || !shorter.every(t => longer.includes(t))) return;
    if (shorter.length < 2 && longer.length > 1) return;   // un solo nombre no basta
    if (shorter.length > bestScore){
      best = bio;
      bestScore = shorter.length;
    }
  });
  return best;
}

/** "Karina Villarroel Jofré, Encargada …" → "Karina Villarroel Jofré"; "Rosa Leautaud - Saucedo" → "Rosa Leautaud-Saucedo" */
function cleanBioName(name){
  return String(name || '')
    .split(',')[0]
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function linkLabel(url){
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const known = Object.keys(LINK_LABELS).find(d => host === d || host.endsWith('.' + d));
    return known ? LINK_LABELS[known] : host;
  } catch (error){
    return url;
  }
}

const memberDialog = document.getElementById('memberDialog');

function openMemberDialog(member){
  if (!memberDialog) return;
  const bio = member.bio;

  const photoBox = memberDialog.querySelector('.member-dialog-photo');
  photoBox.innerHTML = '';
  if (member.src){
    const img = document.createElement('img');
    img.src = member.src;
    img.alt = member.nombre;
    photoBox.appendChild(img);
  } else {
    photoBox.appendChild(buildAvatarFallback(member.nombre));
  }

  const inst = memberDialog.querySelector('.member-dialog-institution');
  inst.textContent = bio.institucion;
  inst.hidden = !bio.institucion;

  memberDialog.querySelector('.member-dialog-name').textContent = cleanBioName(bio.nombre) || member.nombre;

  const text = memberDialog.querySelector('.member-dialog-bio');
  text.innerHTML = '';
  bio.biografia.split(/\n+/).map(p => p.trim()).filter(Boolean).forEach(paragraph => {
    const p = document.createElement('p');
    p.textContent = paragraph;
    text.appendChild(p);
  });

  const links = memberDialog.querySelector('.member-dialog-links');
  links.innerHTML = '';
  (bio.enlaces || []).forEach(url => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = linkLabel(url);
    a.insertAdjacentHTML('beforeend', ' <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M6 3H3v10h10V10M9 3h4v4M13 3L7 9" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    links.appendChild(a);
  });
  links.hidden = !links.children.length;

  memberDialog.querySelector('.member-dialog-body').scrollTop = 0;
  memberDialog.showModal();
  document.body.classList.add('nav-locked');
}

if (memberDialog){
  memberDialog.querySelector('.member-dialog-close').addEventListener('click', () => memberDialog.close());
  memberDialog.addEventListener('click', event => {
    if (event.target === memberDialog) memberDialog.close();   // clic fuera de la tarjeta
  });
  memberDialog.addEventListener('close', () => document.body.classList.remove('nav-locked'));
}

function buildMemberCard(member){
  const card = document.createElement('div');
  card.className = 'member-card';

  const photo = document.createElement('div');
  photo.className = 'member-photo is-loading';

  if (member.bio){
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'member-photo-btn';
    button.setAttribute('aria-label', `Ver biografía de ${member.nombre}`);
    button.addEventListener('click', () => openMemberDialog(member));
    button.appendChild(photo);
    card.appendChild(button);
  } else {
    card.appendChild(photo);
  }

  const h3 = document.createElement('h3');
  h3.textContent = member.nombre;
  card.appendChild(h3);

  if (member.bio){
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'member-bio-link';
    more.textContent = 'Ver biografía';
    more.addEventListener('click', () => openMemberDialog(member));
    card.appendChild(more);
  }

  member.photoEl = photo;
  return card;
}

function fetchJson(url, attempt = 1){
  return fetch(url)
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(data => {
      if (data && data.error) throw new Error(data.error);
      return data;
    })
    .catch(error => {
      if (attempt < 2){
        return new Promise(resolve => setTimeout(resolve, 600))
          .then(() => fetchJson(url, attempt + 1));
      }
      throw error;
    });
}

function loadMemberPhoto(member){
  if (!member.id){
    member.photoEl.replaceWith(buildAvatarFallback(member.nombre));
    return Promise.resolve();
  }
  const url = `${MEMBERS_API_URL}?id=${encodeURIComponent(member.id)}&w=${MEMBERS_PHOTO_WIDTH}`;
  return fetchJson(url)
    .then(data => {
      const img = document.createElement('img');
      member.src = `data:${data.mime};base64,${data.data}`;
      img.src = member.src;
      img.alt = member.nombre;
      img.decoding = 'async';
      member.photoEl.replaceWith(img);
    })
    .catch(error => {
      console.error('Miembros:', member.nombre, error);
      member.photoEl.replaceWith(buildAvatarFallback(member.nombre));
    });
}

/* Carga las fotos de a pocas para no saturar el Apps Script */
function loadMemberPhotos(members){
  let next = 0;
  const worker = () => {
    if (next >= members.length) return Promise.resolve();
    return loadMemberPhoto(members[next++]).then(worker);
  };
  const workers = [];
  for (let i = 0; i < Math.min(MEMBERS_CONCURRENCY, members.length); i++) workers.push(worker());
  return Promise.all(workers);
}

function showMembersStatus(text){
  if (!membersStatus) return;
  membersStatus.classList.remove('is-hidden');
  membersStatus.classList.add('is-error');
  membersStatus.textContent = text;
}

if (membersGrid){
  if (!MEMBERS_API_URL){
    showMembersStatus('Falta configurar MEMBERS_API_URL en conocenos.js.');
  } else {
    fetchJson(MEMBERS_API_URL)
      .then(data => {
        const seen = new Set();
        const members = [];
        ((data && data.imagenes) || []).forEach(file => {
          const nombre = nameFromFilename(file.nombre);
          if (!nombre) return;
          const key = nameKey(nombre);
          if (seen.has(key)) return;   // "Paúl Gómez (1)" y "(2)" → una sola tarjeta
          seen.add(key);
          members.push({ id: file.id, nombre, bio: null, src: '' });
        });

        // Cruzar con las biografías de la hoja
        if (data && data.biografiasError) console.error('Biografías:', data.biografiasError);
        const bios = ((data && data.biografias) || [])
          .filter(bio => (bio.biografia || '').trim() || (bio.institucion || '').trim());
        const used = new Set();
        members.forEach(member => {
          member.bio = findBio(member.nombre, bios, used);
          if (member.bio) used.add(member.bio);
        });

        // Personas con biografía pero sin foto: tarjeta con iniciales
        bios.filter(bio => !used.has(bio)).forEach(bio => {
          console.warn('Miembros: biografía sin foto en la carpeta →', bio.nombre);
          members.push({ id: '', nombre: cleanBioName(bio.nombre), bio, src: '' });
        });
        members.forEach(member => {
          if (!member.bio) console.warn('Miembros: foto sin biografía en la hoja →', member.nombre);
        });
        members.sort((a, b) => nameKey(a.nombre).localeCompare(nameKey(b.nombre), 'es'));

        membersGrid.innerHTML = '';
        members.forEach(member => membersGrid.appendChild(buildMemberCard(member)));

        if (!members.length){
          showMembersStatus('Todavía no hay fotos en la carpeta de miembros.');
          return;
        }
        if (membersStatus) membersStatus.classList.add('is-hidden');
        return loadMemberPhotos(members);
      })
      .catch(error => {
        console.error(error);
        showMembersStatus('No pudimos cargar los miembros. Intenta recargar la página en unos segundos.');
      });
  }
}

/* ---------------------------------------------------
   Galería (carpeta privada de Google Drive)
   Las fotos se sirven a través de un Google Apps Script
   (mismo esquema que apps-script/miembros.gs, pero con
   el FOLDER_ID de la carpeta de la galería). Pega aquí la URL
   /exec de la implementación. Mientras esté vacía o la carpeta
   no tenga fotos, la sección no se muestra.
   Orden: por nombre de archivo (01-..., 02-...).
   Pie de foto: la "descripción" del archivo en Drive.
--------------------------------------------------- */
const GALLERY_URL = "";
const GALLERY_CONCURRENCY = 3;

const gallerySection = document.getElementById('galeria');
const galleryGrid = document.getElementById('galleryGrid');
const lightbox = document.getElementById('lightbox');
const lightboxImg = document.getElementById('lightboxImg');
const lightboxCaption = document.getElementById('lightboxCaption');

const galleryItems = []; // { descripcion, src, button }
let lightboxIndex = -1;

function buildGalleryTile(item, index){
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'gallery-item is-loading';
  button.setAttribute('aria-label', item.descripcion || `Abrir foto ${index + 1}`);
  button.disabled = true;
  button.addEventListener('click', () => openLightbox(index));
  return button;
}

function loadGalleryImage(entry){
  return fetchJson(`${GALLERY_URL}?id=${encodeURIComponent(entry.id)}`)
    .then(data => {
      entry.src = `data:${data.mime};base64,${data.data}`;
      const img = document.createElement('img');
      img.src = entry.src;
      img.alt = entry.descripcion || 'Foto del GT Cultura Oceánica';
      img.decoding = 'async';
      entry.button.appendChild(img);
      entry.button.classList.remove('is-loading');
      entry.button.disabled = false;
    })
    .catch(error => {
      console.error('Galería:', error);
      entry.button.remove();
    });
}

/* Carga las fotos de a pocas para no saturar el Apps Script */
function loadAllImages(entries){
  let next = 0;
  const worker = () => {
    if (next >= entries.length) return Promise.resolve();
    const entry = entries[next++];
    return loadGalleryImage(entry).then(worker);
  };
  const workers = [];
  for (let i = 0; i < Math.min(GALLERY_CONCURRENCY, entries.length); i++) workers.push(worker());
  return Promise.all(workers).then(() => {
    if (!galleryGrid.children.length) gallerySection.classList.add('is-hidden');
  });
}

function openLightbox(index){
  const entry = galleryItems[index];
  if (!entry || !entry.src) return;
  lightboxIndex = index;
  lightboxImg.src = entry.src;
  lightboxImg.alt = entry.descripcion || 'Foto del GT Cultura Oceánica';
  lightboxCaption.textContent = entry.descripcion;
  lightboxCaption.hidden = !entry.descripcion;
  if (lightbox.hidden){
    lightbox.hidden = false;
    document.body.classList.add('nav-locked');
    lightbox.querySelector('.lightbox-close').focus();
  }
}

function closeLightbox(){
  if (lightbox.hidden) return;
  lightbox.hidden = true;
  document.body.classList.remove('nav-locked');
  const entry = galleryItems[lightboxIndex];
  if (entry && entry.button.isConnected) entry.button.focus();
  lightboxIndex = -1;
}

function stepLightbox(delta){
  const loaded = galleryItems.filter(e => e.src && e.button.isConnected);
  if (loaded.length < 2) return;
  const pos = loaded.indexOf(galleryItems[lightboxIndex]);
  const target = loaded[(pos + delta + loaded.length) % loaded.length];
  openLightbox(galleryItems.indexOf(target));
}

if (lightbox){
  lightbox.querySelector('.lightbox-close').addEventListener('click', closeLightbox);
  lightbox.querySelector('.lightbox-prev').addEventListener('click', () => stepLightbox(-1));
  lightbox.querySelector('.lightbox-next').addEventListener('click', () => stepLightbox(1));
  lightbox.addEventListener('click', event => {
    if (event.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', event => {
    if (lightbox.hidden) return;
    if (event.key === 'Escape') closeLightbox();
    if (event.key === 'ArrowLeft') stepLightbox(-1);
    if (event.key === 'ArrowRight') stepLightbox(1);
  });
}

if (GALLERY_URL && galleryGrid && gallerySection){
  fetchJson(GALLERY_URL)
    .then(data => {
      const images = (data && data.imagenes) || [];
      if (!images.length) return;

      images.forEach((image, index) => {
        const entry = {
          id: image.id,
          descripcion: (image.descripcion || '').trim(),
          src: '',
          button: null,
        };
        entry.button = buildGalleryTile(entry, index);
        galleryItems.push(entry);
        galleryGrid.appendChild(entry.button);
      });

      gallerySection.classList.remove('is-hidden');
      return loadAllImages(galleryItems);
    })
    .catch(error => console.error('Galería:', error));
}
