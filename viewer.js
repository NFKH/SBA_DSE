
const annotationFiles = Object.freeze({
  person: 'annotations/persons.xml',
  place: 'annotations/places.xml',
  event: 'annotations/events.xml',
  theme: 'annotations/themes.xml',
  comment: 'annotations/editorial-comments.xml',
  date: 'annotations/dates.xml'
});

const basePath = 'manuscripts/';
const TEI_NS = 'http://www.tei-c.org/ns/1.0';

const annotationData = {};

let manuscripts = [];
let manuscriptIndex = 0;

// XML loading and annotation lookup
async function loadXML(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to fetch ${path}`);

  const text = await response.text();
  return new window.DOMParser().parseFromString(text, 'application/xml');
}

async function preloadAnnotationData() {
  await Promise.all(
    Object.entries(annotationFiles).map(async ([type, path]) => {
      try {
        annotationData[type] = await loadXML(path);
      } catch (error) {
        console.warn(`Could not load ${type} annotations from ${path}:`, error);
      }
    })
  );
}

function getXmlId(element) {
  return element?.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'id') || '';
}

function extractDescriptionFromRef(type, ref) {
  const id = ref.split('#').pop();
  const doc = annotationData[type];
  if (!doc) return ref;

  if (type === 'person') {
    const persons = doc.getElementsByTagNameNS(TEI_NS, 'person');

    for (const person of persons) {
      if (getXmlId(person) !== id) continue;

      const full =
        person.querySelector("persName[type='full']")?.textContent ||
        person.getElementsByTagNameNS(TEI_NS, 'persName')[0]?.textContent ||
        'No full name';

      const epithet = person.querySelector("persName[type='epithet']")?.textContent || '';
      const note = person.getElementsByTagNameNS(TEI_NS, 'note')[0]?.textContent.trim();
      const heading = epithet ? `${full}<br><em>${epithet}</em>` : full;

      return note ? `${heading}<br>${note}` : heading;
    }
  }

  if (type === 'place') {
    const places = doc.getElementsByTagNameNS(TEI_NS, 'place');

    for (const place of places) {
      if (getXmlId(place) !== id) continue;

      const name = place.getElementsByTagNameNS(TEI_NS, 'placeName')[0]?.textContent || '';
      const geo = place.getElementsByTagNameNS(TEI_NS, 'geo')[0]?.textContent || '';
      const note = place.getElementsByTagNameNS(TEI_NS, 'note')[0]?.textContent || '';

      let description = name;
      if (note) description += `<br>${note}`;
      if (geo) description += `<br>Coordinates: ${geo}`;

      return description;
    }
  }

  if (type === 'date') {
    const dates = doc.getElementsByTagNameNS(TEI_NS, 'date');

    for (const date of dates) {
      if (getXmlId(date) !== id) continue;

      const when = date.getAttribute('when') || '';
      const description = date.querySelector('desc')?.textContent || '';

      return description ? `${when}<br>${description}` : when;
    }
  }

  
  if (type === 'event') {
    const events = doc.getElementsByTagNameNS(TEI_NS, 'event');
    const event = Array.from(events).find(record => getXmlId(record) === id);
    if (!event) return ref;

    const label = event.getElementsByTagNameNS(TEI_NS, 'label')[0]?.textContent.trim();
    const summary = event.getElementsByTagNameNS(TEI_NS, 'desc')[0]?.textContent.trim();

    return [label, summary].filter(Boolean).join(' — ') || ref;
  }

  if (type === 'comment' || type === 'theme') {
    const categories = doc.getElementsByTagNameNS(TEI_NS, 'category');

    for (const category of categories) {
      if (getXmlId(category) === id) {
        return category.getElementsByTagNameNS(TEI_NS, 'catDesc')[0]?.textContent ||
          '(no description)';
      }
    }
  }

  return ref;
}

// Transcription rendering
function findViafUrl(ref) {
  const people = annotationData.person?.getElementsByTagNameNS(TEI_NS, 'person') ?? [];
  const personId = ref.split('#').pop();
  const person = Array.from(people).find(record => getXmlId(record) === personId);
  const identifiers = person?.getElementsByTagNameNS(TEI_NS, 'idno') ?? [];
  const viaf = Array.from(identifiers).find(idno => idno.getAttribute('type') === 'VIAF');
  const url = viaf?.textContent.trim() ?? '';

  return /^https:\/\/viaf\.org\/(?:en\/)?viaf\/\d+\/?$/.test(url) ? url : '';
}

function appendAuthorityLink(box, element) {
  const { type, entityRef } = element.dataset;
  if (!entityRef || !['person', 'place'].includes(type)) return;

  const authority = type === 'person' ? 'VIAF' : 'GeoNames';
  const id = decodeURIComponent(entityRef).split('#').pop();

  const records = annotationData[type]?.getElementsByTagNameNS(TEI_NS, type) ?? [];
  const record = Array.from(records).find(item => getXmlId(item) === id);
  const identifiers = record?.getElementsByTagNameNS(TEI_NS, 'idno') ?? [];
  const identifier = Array.from(identifiers).find(item => item.getAttribute('type') === authority);
  const url = identifier?.textContent.trim() ?? '';

  const pattern = type === 'person'
    ? /^https:\/\/viaf\.org\/(?:en\/)?viaf\/\d+\/?$/
    : /^https:\/\/(?:(?:www|sws)\.)?geonames\.org\/\d+(?:\/[a-z0-9-]+\.html)?\/?$/i;

  if (!pattern.test(url)) return;

  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = `View ${authority} record`;

  box.append(document.createElement('br'), link);
}

function renderTEIText(node) {
  let html = '';

  node.childNodes.forEach(child => {
    if (child.nodeType === 1) {
      const tag = child.localName;
      const ref = child.getAttribute('ref');
      const xmlId = getXmlId(child);

      const classMap = {
        persName: 'person',
        placeName: 'place',
        orgName: 'org',
        date: 'date'
      };

      if (ref && tag in classMap) {
        const type = classMap[tag];
        const description = extractDescriptionFromRef(type, ref).replace(/"/g, '&quot;');
        const content = renderTEIText(child);
        const entityRef = ['person', 'place'].includes(type)
          ? ` data-entity-ref="${encodeURIComponent(ref)}"`
          : '';

        html += `<span class="annotated ${type}" data-type="${type}" data-desc="${description}"${entityRef}>${content}</span>`;
        return;
      }

      switch (tag) {
        case 'p': {
          const content = renderTEIText(child);
          html += `<p${xmlId ? ` id="${xmlId}"` : ''}>${content}</p>`;
          break;
        }

        case 'subst':
          html += `<span class="tei-subst">${renderTEIText(child)}</span>`;
          break;

        case 'del':
          html += `<del class="tei-del">${renderTEIText(child)}</del>`;
          break;

        case 'add': {
          const placement = child.getAttribute('place') === 'above' ? ' tei-add--above' : '';
          html += `<ins class="tei-add${placement}">${renderTEIText(child)}</ins>`;
          break;
        }

        case 'rs': {
          const content = renderTEIText(child);

          if (child.getAttribute('type') === 'event' && ref) {
            const description = extractDescriptionFromRef('event', ref)
              .replace(/&/g, '&amp;')
              .replace(/"/g, '&quot;')
              .replace(/</g, '&lt;');

            html += `<span class="annotated tei-event" role="button" tabindex="0" data-type="event" data-desc="${description}">${content}</span>`;
          } else {
            html += content;
          }

          break;
        }

        case 'lb':
          html += '<br/>';
          break;

        case 'date': {
          const content = renderTEIText(child);
          html += `<span${xmlId ? ` id="${xmlId}"` : ''}>${content}</span>`;
          break;
        }

        case 'seg': {
          const ana = child.getAttribute('ana');
          const content = renderTEIText(child);

          if (ana) {
            const type = child.getAttribute('type') === 'theme' ? 'theme' : 'comment';
            const description = extractDescriptionFromRef(type, ana).replace(/"/g, '&quot;');

            html += `<span${xmlId ? ` id="${xmlId}"` : ''} class="annotated ${type}" data-type="${type}" data-desc="${description}">${content}</span>`;
          } else {
            html += content;
          }

          break;
        }

        case 'choice': {
          const readings = Array.from(child.children);
          const previous = readings.find(reading =>
            reading.localName === 'sic' &&
            reading.getAttribute('source') === '#crowd-transcription'
          );
          const corrected = readings.find(reading => reading.localName === 'corr');

          if (previous && corrected) {
            html += `<span class="tei-transcription-choice" tabindex="0">`
              + renderTEIText(corrected)
              + `<span class="tei-transcription-tooltip">`
              + `Crowdsourced reading: ${renderTEIText(previous)}`
              + `</span></span>`;
            break;
          }

          const correction = child.getElementsByTagNameNS(TEI_NS, 'corr')[0];
          const expansion = child.getElementsByTagNameNS(TEI_NS, 'expan')[0];
          html += renderTEIText(correction || expansion || child);
          break;
        }

        case 'div': {
          const content = renderTEIText(child);
          const type = child.getAttribute('type');

          if (type === 'day') {
            html += `<div class="diary-day">${content}</div>`;
          } else if (type === 'agenda-info') {
            html += `<div class="agenda-info">${content}</div>`;
          } else {
            html += content;
          }

          break;
        }

        case 'unclear': {
          const reading = renderTEIText(child).trim() || '[?]';
          const fromCrowd = child.getAttribute('source') === '#crowd-transcription';
          const reviewedByEditor = child.getAttribute('resp') === '#n-fkh';

          let label = 'Uncertain reading';
          if (fromCrowd && reviewedByEditor) {
            label = 'Uncertain crowdsourced reading, retained by the editor';
          } else if (fromCrowd) {
            label = 'Uncertain crowdsourced reading';
          } else if (reviewedByEditor) {
            label = 'Tentative reading by the editor';
          }

          html += `<span class="tei-transcription-choice" tabindex="0">`
            + reading
            + `<span class="tei-transcription-tooltip">${label}</span>`
            + `</span>`;
          break;
        }

        case 'pb':
          break;

        default:
          html += renderTEIText(child);
      }
    } else if (child.nodeType === 3) {
      html += child.textContent;
    }
  });

  return html;
}

// Annotation panel
function activateAnnotationClicks(container) {
  container.querySelectorAll('.annotated').forEach(element => {
    if (element.matches('.tei-event')) {
      element.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          element.click();
        }
      });
    }

    element.addEventListener('click', event => {
      // Let the innermost annotation handle the click once.
      event.stopPropagation();

      const { desc: description, type } = element.dataset;
      const panel = document.getElementById('annotations-content');
      const label = type === 'comment' ? 'Editorial note' : type.toUpperCase();

      panel.innerHTML = `
        <div class="annotation-box ${type}">
          <strong>${label}</strong><br>${type === 'event' ? '' : description}
        </div>
      `;

      const box = panel.firstElementChild;

      if (type === 'event') {
        box.insertAdjacentText('beforeend', description);
      }

      // Show the authority link for the annotation that was clicked.
      appendAuthorityLink(box, element);

      // Then show any enclosing annotations.
      let related = element.parentElement?.closest('.annotated[data-type][data-desc]');

      while (related) {
        const { type: relatedType, desc: relatedDescription } = related.dataset;

        if (relatedDescription?.trim()) {
          box.classList.add('has-related-annotations');

          const heading = document.createElement('strong');
          heading.textContent = relatedType === 'comment'
            ? 'Editorial note'
            : relatedType.toUpperCase();

          box.append(document.createElement('br'), heading);

          // Keep line breaks in person, place, and date descriptions.
          for (const line of relatedDescription.split(/<br\s*\/?>/i)) {
            box.append(document.createElement('br'), line.replace(/<\/?em>/gi, ''));
          }
          appendAuthorityLink(box, related);
        }
        
        related = related.parentElement?.closest('.annotated[data-type][data-desc]');
      }

      document.getElementById('annotations-box')?.classList.remove('d-none');
      document.querySelector('.transcription-box')?.classList.add('with-annotations');
    });
  });
}

function closeAnnotations() {
  document.getElementById('annotations-box')?.classList.add('d-none');
  document.querySelector('.transcription-box')?.classList.remove('with-annotations');
}

function updateTextForPage(pageIndex) {
  const container = document.getElementById('transcription-content');
  const page = window.currentPages?.[pageIndex];

  if (!page) {
    console.warn('No page found at index:', pageIndex);
    return;
  }

  container.innerHTML = renderTEIText(page.element);
  activateAnnotationClicks(container);
  closeAnnotations();

  const image = document.getElementById('page-image');

  if (image) {
    image.alt = `Page ${page.pageNumber}`;

    if (page.imageUrl) {
      image.src = page.imageUrl;
      image.style.display = 'block';
    } else {
      image.removeAttribute('src');
      image.style.display = 'none';
    }
  }
}

// IIIF canvas matching and Mirador synch
let viewerRequest = 0;
let miradorWindowId = null;
let unsubscribeMirador = null;

function iiifImageKey(value) {
  if (!value) return '';

  // Library of Congress service URL and image URL identifier matching.
  const url = decodeURIComponent(value);
  const locImage = url.match(/(mss\d+)[:/](mss\d+-\d+)[:/](\d+)/i);

  if (locImage) return locImage.slice(1).join(':').toLowerCase();

  return url.replace(/\/full\/.*$/, '').replace(/\/$/, '');
}

function canvasIdsByImage(manifest) {
  const canvases = manifest.items ?? manifest.sequences?.[0]?.canvases ?? [];
  const ids = new Map();

  for (const canvas of canvases) {
    const canvasId = canvas.id ?? canvas['@id'];
    const v2Images = (canvas.images ?? []).map(annotation => annotation.resource);
    const v3Images = (canvas.items ?? []).flatMap(page =>
      (page.items ?? []).flatMap(annotation => annotation.body ?? [])
    );

    for (const image of [...v2Images, ...v3Images]) {
      const services = [image?.service].flat().filter(Boolean);

      for (const resource of [image, ...services]) {
        const url = typeof resource === 'string'
          ? resource
          : resource?.id ?? resource?.['@id'];

        const key = iiifImageKey(url);
        if (key && canvasId) ids.set(key, canvasId);
      }
    }
  }

  return ids;
}

function buildViewerPages(teiDoc) {
  const surfaces = new Map(
    Array.from(teiDoc.getElementsByTagNameNS(TEI_NS, 'surface'), surface => [
      getXmlId(surface),
      surface.getAttribute('facs')
    ])
  );

  const pages = [];

  for (const div of teiDoc.getElementsByTagNameNS(TEI_NS, 'div')) {
    if (!['diary-page', 'manuscript-page'].includes(div.getAttribute('type'))) continue;

    const pb = div.getElementsByTagNameNS(TEI_NS, 'pb')[0];
    if (!pb) continue;

    const facs = pb.getAttribute('facs') || '';
    const hasTranscription = Array.from(div.querySelectorAll('[type="diary-entry"] p'))
      .some(paragraph => paragraph.textContent.trim());

    pages.push({
      pageNumber: pb.getAttribute('n') || String(pages.length + 1),
      imageUrl: facs.startsWith('#') ? surfaces.get(facs.slice(1)) : facs,
      hasTranscription,
      element: div
    });
  }

  return pages;
}

async function renderViewer(fileName, requestedPage = '') {
  const request = ++viewerRequest;
  const selector = document.getElementById('surface-selector');
  const transcription = document.getElementById('transcription-content');
  const annotations = document.getElementById('annotations-content');
  const metadata = document.getElementById('metadata-content');

  unsubscribeMirador?.();
  unsubscribeMirador = null;

  if (miradorWindowId) {
    window.miradorInstance.store.dispatch(Mirador.actions.removeWindow(miradorWindowId));
    miradorWindowId = null;
  }

  selector.disabled = true;
  selector.onchange = null;
  selector.replaceChildren();
  transcription.textContent = 'Loading transcription…';
  annotations.replaceChildren();
  metadata.replaceChildren();
  closeAnnotations();

  let teiDoc;

  try {
    teiDoc = await loadXML(basePath + fileName);
  } catch (error) {
    if (request !== viewerRequest) return;

    transcription.textContent = 'The transcription could not be loaded.';
    console.error(error);
    return;
  }

  if (request !== viewerRequest) return;

  annotationData._teiDoc = teiDoc;

  const pages = buildViewerPages(teiDoc);
  window.currentPages = pages;

  pages.forEach((page, index) => {
    selector.add(new Option(`Page ${page.pageNumber}`, String(index)));
  });

  fillMetadataPanel(fileName);

  const firstContent = pages.findIndex(page => page.hasTranscription);

  if (firstContent === -1) {
    transcription.textContent = 'No transcribed diary entries were found.';
    return;
  }

  const linkedPage = pages.findIndex(page => String(page.pageNumber) === requestedPage);
  const startIndex = linkedPage >= 0 ? linkedPage : firstContent;

  function showTranscription(index) {
    selector.selectedIndex = index;

    if (index >= 0) {
      updateTextForPage(index);
    } else {
      transcription.replaceChildren();
    }

    if (!transcription.textContent.trim()) {
      transcription.textContent = 'No transcription is available for this scan.';
      closeAnnotations();
    }
  }

  showTranscription(startIndex);

  try {
    const manuscript = manuscripts.find(item => item.file === fileName);
    if (!manuscript?.manifest) throw new Error(`No IIIF manifest for ${fileName}`);

    const manifestPath = manuscript.manifest.startsWith('manifests/')
      ? `scripts/${manuscript.manifest}`
      : manuscript.manifest;

    const manifestUrl = new URL(manifestPath, window.location.href).href;
    const response = await fetch(manifestUrl, { signal: AbortSignal.timeout(10000) });

    if (!response.ok) throw new Error(`IIIF manifest returned HTTP ${response.status}`);

    const manifest = await response.json();
    if (request !== viewerRequest) return;

    const canvasIds = canvasIdsByImage(manifest);

    for (const page of pages) {
      page.canvasId = canvasIds.get(iiifImageKey(page.imageUrl));
    }

    const canvasId = pages[startIndex].canvasId;

    if (!canvasId) {
      throw new Error(`No matching IIIF canvas for page ${pages[startIndex].pageNumber}`);
    }

    window.miradorInstance ??= Mirador.viewer({
      id: 'iiif-viewer-0',
      windows: [],
      osdConfig: {
        homeFillsViewer: false,
        preserveViewport: false,
        preserveImageSizeOnResize: false
      }
    });

    const { store } = window.miradorInstance;
    const windowId = `diary-window-${request}`;
    const actions = Mirador.actions;

    store.dispatch(actions.addWindow({
      id: windowId,
      manifest,
      manifestId: manifestUrl,
      canvasId,
      view: 'single',
      allowClose: false,
      allowMaximize: false,
      allowFullscreen: false
    }));

    miradorWindowId = windowId;

    Array.from(selector.options).forEach((option, index) => {
      option.disabled = !pages[index].canvasId;
    });

    // A selection in the transcription menu changes the Mirador canvas.
    selector.onchange = () => {
      const page = pages[selector.selectedIndex];
      if (page?.canvasId) store.dispatch(actions.setCanvas(windowId, page.canvasId));
    };

    // Mirador arrows and thumbnails change the displayed transcription.
    let lastCanvasId;

    const syncTranscription = () => {
      const currentCanvasId = Mirador.selectors.getWindow(
        store.getState(), { windowId }
      )?.canvasId;

      if (!currentCanvasId || currentCanvasId === lastCanvasId) return;

      lastCanvasId = currentCanvasId;
      showTranscription(pages.findIndex(page => page.canvasId === currentCanvasId));
    };

    unsubscribeMirador = store.subscribe(syncTranscription);
    syncTranscription();
  } catch (error) {
    if (request !== viewerRequest) return;

    console.error('Mirador synchronization failed:', error);
    selector.onchange = () => showTranscription(selector.selectedIndex);
  }

  selector.disabled = false;
}

// Manuscript navigation and metadata
function updateManuscriptView(index, requestedPage = '') {
  manuscriptIndex = index;
  const manuscript = manuscripts[index];
  if (!manuscript) return;

  renderViewer(manuscript.file, requestedPage);

  document.getElementById('manuscript-date').textContent =
    manuscript.titleShort || manuscript.titleFull || manuscript.title || manuscript.file;

  document.getElementById('prev-manuscript').disabled = index === 0;
  document.getElementById('next-manuscript').disabled = index === manuscripts.length - 1;
}

function setupmanuscriptNavigation() {
  const urlParams = new URLSearchParams(window.location.search);
  const fileParam = urlParams.get('file');

  fetch('data/manuscripts_order.json')
    .then(response => response.json())
    .then(data => {
      manuscripts = data;

      if (fileParam) {
        const index = manuscripts.findIndex(manuscript => manuscript.file === fileParam);

        if (index !== -1) {
          updateManuscriptView(index, urlParams.get('page') || '');
          return;
        }

        console.warn(`File '${fileParam}' not found in data/manuscripts_order.json`);
      }

      updateManuscriptView(0);
    });

  document.getElementById('prev-manuscript').addEventListener('click', () => {
    if (manuscriptIndex > 0) updateManuscriptView(manuscriptIndex - 1);
  });

  document.getElementById('next-manuscript').addEventListener('click', () => {
    if (manuscriptIndex < manuscripts.length - 1) updateManuscriptView(manuscriptIndex + 1);
  });
}

function fillMetadataPanel(fileName) {
  const container = document.getElementById('metadata-content');
  container.innerHTML = '';

  const teiDoc = annotationData._teiDoc;
  if (!teiDoc) return;

  const title = teiDoc.getElementsByTagNameNS(TEI_NS, 'title')[0]?.textContent || '(untitled)';
  const repository = teiDoc.getElementsByTagNameNS(TEI_NS, 'repository')[0]?.textContent || '';
  const abstract = teiDoc.getElementsByTagNameNS(TEI_NS, 'abstract')[0]?.textContent || '';

  container.innerHTML = `
    <div class="mb-3">
      <strong>Title:</strong><br>${title}
    </div>
    <div class="mb-3">
      <strong>Repository:</strong><br>${repository}
    </div>
    <div class="mb-3">
      <strong>File:</strong><br>${fileName}
    </div>
    <div class="mb-3">
      <strong>Abstract:</strong><br>${abstract}
    </div>
  `;
}

document.addEventListener('DOMContentLoaded', () => {
  preloadAnnotationData().then(() => {
    setupmanuscriptNavigation();
  });

  document.getElementById('close-annotations')
    ?.addEventListener('click', closeAnnotations);

  const toggleSidebarBtn = document.getElementById('toggle-sidebar');
  const sidebar = document.getElementById('metadata-sidebar');
  const closeSidebarBtn = document.getElementById('close-sidebar');
  const mainContent = document.querySelector('.main-content');

  toggleSidebarBtn?.addEventListener('click', () => {
    sidebar.classList.add('open');
    mainContent?.classList.add('sidebar-open');
  });

  closeSidebarBtn?.addEventListener('click', () => {
    sidebar.classList.remove('open');
    mainContent?.classList.remove('sidebar-open');
  });
});