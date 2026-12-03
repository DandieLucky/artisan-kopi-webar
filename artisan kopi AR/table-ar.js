import { labels, models } from "./app.js";
import { setCameraAmbient, startAmbient } from "./ambient.js";

const dialog = document.querySelector("#tableDialog");
const preview = document.querySelector("#tablePreview");
const picker = document.querySelector("#tableDrink");
const status = document.querySelector("#tableStatus");
const start = document.querySelector("#startTable");
const overlay = document.querySelector("#tableOverlay");
const activeDrink = document.querySelector("#tableActiveDrink");
const placementStatus = document.querySelector("#placementStatus");
const move = document.querySelector("#moveDrink");

const searchMessage = "Arahkan kamera ke meja atau lantai yang terang. Gerakkan ponsel perlahan.";
const unsupportedMessage = "AR permukaan memerlukan Chrome di Android dengan dukungan ARCore. Kamu bisa melihat model 3D di sini.";
const glassHeight = 0.15;
const stableDuration = 450;
const stableRadius = 0.035;
const minimumUpwardNormal = Math.cos(Math.PI / 12);

let renderer, world, camera, drink, ring, point, candidate;
let session, hitSource;
let pending = false;
let supported = Boolean(navigator.xr);
let openedFromMenu = false;
let stableSince;
let currentModel;
let pointerX;

labels.forEach((label, index) => picker.add(new Option(label, index)));

navigator.xr?.isSessionSupported("immersive-ar").then(available => {
  supported = available;
  if (!available && !pending && !session) showDrink();
}).catch(() => {});

function setupViewer() {
  const THREE = window.AFRAME.THREE;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");

  world = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 0.01, 30);
  world.add(new THREE.HemisphereLight(0xfff9ee, 0x99908a, 2));
  const key = new THREE.DirectionalLight(0xfff0dc, 2);
  key.position.set(-1, 2, 2);
  world.add(key);

  drink = new THREE.Group();
  world.add(drink);

  ring = new THREE.Mesh(
    new THREE.RingGeometry(0.045, 0.051, 48),
    new THREE.MeshBasicMaterial({ color: 0xffe2ad, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  world.add(ring);
  point = new THREE.Vector3();
  candidate = new THREE.Vector3();

  preview.append(renderer.domElement);
  new ResizeObserver(renderPreview).observe(preview);
}

function renderPreview() {
  if (!dialog.open || !renderer || session || !preview.clientHeight) return;
  const { clientWidth, clientHeight } = preview;
  renderer.setSize(clientWidth, clientHeight, false);
  camera.aspect = clientWidth / clientHeight;
  camera.position.set(0, 0.14, 0.32);
  camera.lookAt(0, glassHeight / 2, 0);
  camera.updateProjectionMatrix();
  renderer.render(world, camera);
}

function showDrink() {
  if (!dialog.open || !renderer) return;

  const source = models[picker.value].getObject3D?.("mesh");
  drink.clear();
  currentModel = null;
  start.disabled = true;
  if (!source) {
    if (!pending) status.textContent = supported
      ? "Model sedang dimuat. Jika gambar 3D belum muncul, coba muat ulang halaman."
      : unsupportedMessage;
    renderPreview();
    return;
  }

  const THREE = window.AFRAME.THREE;
  currentModel = source.clone(true);
  const bounds = new THREE.Box3().setFromObject(currentModel);
  const center = bounds.getCenter(new THREE.Vector3());
  currentModel.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
  const normalized = new THREE.Group();
  normalized.scale.setScalar(glassHeight / (bounds.max.y - bounds.min.y));
  normalized.add(currentModel);
  drink.add(normalized);
  drink.position.set(0, 0, 0);
  drink.rotation.y = 0;
  if (session) {
    resetPlacement();
    return;
  }
  drink.visible = true;
  if (!pending) status.textContent = supported
    ? "Geser model untuk memutarnya, atau buka kamera untuk mencoba di meja."
    : unsupportedMessage;
  start.disabled = !supported || pending;
  renderPreview();
}

function resetPlacement() {
  stableSince = undefined;
  drink.visible = false;
  ring.visible = false;
  move.hidden = true;
  placementStatus.textContent = currentModel ? searchMessage : "Memuat model " + labels[picker.value] + "…";
}

function trackSurface(time, frame) {
  if (!currentModel || drink.visible || !hitSource) return;
  const referenceSpace = renderer.xr.getReferenceSpace();
  const pose = frame.getHitTestResults(hitSource)[0]?.getPose(referenceSpace);
  if (!pose || pose.transform.matrix[5] < minimumUpwardNormal) {
    if (ring.visible) resetPlacement();
    return;
  }

  const { x, y, z } = pose.transform.position;
  point.set(x, y, z);
  ring.position.copy(point);
  ring.position.y += 0.002;
  if (!ring.visible) {
    ring.visible = true;
    placementStatus.textContent = "Permukaan ditemukan. Tahan kamera sebentar.";
  }

  if (stableSince === undefined || point.distanceToSquared(candidate) > stableRadius ** 2) {
    candidate.copy(point);
    stableSince = time;
    return;
  }

  if (time - stableSince < stableDuration) return;
  drink.position.copy(point);
  drink.visible = true;
  ring.visible = false;
  move.hidden = false;
  placementStatus.textContent = labels[picker.value] + " sudah diletakkan.";
}

function finishSession(endedSession) {
  if (session !== endedSession) return;
  hitSource?.cancel();
  hitSource = null;
  session = null;
  picker.disabled = pending;
  renderer.setAnimationLoop(null);
  overlay.hidden = true;
  resetPlacement();
  setCameraAmbient("table", false);
  showDrink();
  if (dialog.open && !start.disabled) start.focus();
}

async function startSession() {
  if (pending || session || !supported) return;
  startAmbient();
  pending = true;
  start.disabled = true;
  picker.disabled = true;
  status.textContent = "Mempersiapkan kamera AR…";
  activeDrink.textContent = labels[picker.value];
  placementStatus.textContent = status.textContent;
  overlay.hidden = false;

  let requested;
  try {
    requested = await navigator.xr.requestSession("immersive-ar", {
      requiredFeatures: ["hit-test", "dom-overlay"],
      domOverlay: { root: overlay }
    });
    if (!dialog.open) {
      await requested.end();
      overlay.hidden = true;
      return;
    }

    session = requested;
    requested.addEventListener("end", () => {
      // Allow Three.js to restore the regular canvas before drawing the preview.
      requestAnimationFrame(() => finishSession(requested));
    }, { once: true });
    resetPlacement();
    drink.rotation.y = 0;
    await renderer.xr.setSession(requested);
    const viewerSpace = await requested.requestReferenceSpace("viewer");
    const source = await requested.requestHitTestSource({ space: viewerSpace });
    if (session !== requested || !dialog.open) {
      source.cancel();
      return;
    }
    hitSource = source;
    setCameraAmbient("table", true);
    renderer.setAnimationLoop((time, frame) => {
      if (frame) trackSurface(time, frame);
      renderer.render(world, camera);
    });
  } catch (error) {
    if (requested && session === requested) {
      await requested.end().catch(() => {});
      // Let the end-event frame restore the preview before reporting the error.
      await new Promise(resolve => requestAnimationFrame(resolve));
      finishSession(requested);
    }
    overlay.hidden = true;
    if (error.name === "NotSupportedError") supported = false;
    status.textContent = supported
      ? "Kamera AR gagal dibuka. Periksa izin kamera dan Google Play Services untuk AR, lalu coba lagi."
      : unsupportedMessage;
    console.warn("Kamera AR:", error);
  } finally {
    pending = false;
    picker.disabled = Boolean(session);
    start.disabled = !supported || Boolean(session) || !currentModel;
  }
}

function openTable(drinkIndex) {
  if (pending || session || dialog.open) return;
  openedFromMenu = drinkIndex !== undefined;
  if (openedFromMenu) picker.value = drinkIndex;
  dialog.showModal();
  status.textContent = "Mempersiapkan pratinjau 3D…";
  try {
    if (!renderer) setupViewer();
    showDrink();
    // Request immersive AR during the card click, even while its model is still loading.
    if (openedFromMenu) startSession();
  } catch (error) {
    status.textContent = "Pratinjau atau kamera AR belum tersedia pada browser ini.";
    console.warn("Pratinjau AR:", error);
  }
}

document.querySelector("#openTable").addEventListener("click", () => openTable());
document.querySelectorAll("[data-table-drink]").forEach(card => {
  const drinkIndex = models.findIndex(model => model.dataset.drink === card.dataset.tableDrink);
  card.addEventListener("click", () => openTable(drinkIndex));
});
picker.addEventListener("change", showDrink);
models.forEach((model, index) => {
  model.addEventListener("model-loaded", () => {
    if (picker.selectedIndex === index) showDrink();
  });
});
start.addEventListener("click", startSession);
move.addEventListener("click", resetPlacement);
document.querySelector("#endTable").addEventListener("click", () => {
  if (openedFromMenu || !session) dialog.close();
  else session.end().catch(console.warn);
});
dialog.addEventListener("cancel", event => {
  if (!session || openedFromMenu) return;
  event.preventDefault();
  session.end().catch(console.warn);
});
dialog.addEventListener("close", () => {
  overlay.hidden = true;
  session?.end().catch(console.warn);
});
preview.addEventListener("pointerdown", event => {
  pointerX = event.clientX;
  preview.setPointerCapture(event.pointerId);
});
preview.addEventListener("pointermove", event => {
  if (pointerX === undefined || !currentModel) return;
  drink.rotation.y += (event.clientX - pointerX) * 0.012;
  pointerX = event.clientX;
  renderPreview();
});
preview.addEventListener("lostpointercapture", () => { pointerX = undefined; });
