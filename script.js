// [필수] Google Apps Script 웹 앱 배포 후 발급된 /exec URL을 여기에 붙여넣으세요!
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbw1zLXY_CaveTOH0GECpJ-nMTAT_FuJhn773cu5J4BsaLsHfczSQirCV7TqPhqzbrE_Zg/exec";

let cameraStream = null;
let isAnalyzing = false;
let pendingCameraImage = null;
let pendingUploadImage = null;

// DOM 요소
const themeToggleBtn = document.getElementById("theme-toggle");
const statusBar = document.getElementById("status-bar");
const tabCamera = document.getElementById("tab-camera");
const tabUpload = document.getElementById("tab-upload");
const cameraSection = document.getElementById("camera-section");
const uploadSection = document.getElementById("upload-section");

const videoEl = document.getElementById("webcam-video");
const capturedImg = document.getElementById("captured-image");
const webcamPlaceholder = document.getElementById("webcam-placeholder");
const startCamBtn = document.getElementById("start-cam-btn");
const snapBtn = document.getElementById("snap-btn");
const retakeBtn = document.getElementById("retake-btn");
const stopCamBtn = document.getElementById("stop-cam-btn");
const analyzeCamBtn = document.getElementById("analyze-cam-btn");

const imageInput = document.getElementById("image-input");
const uploadLabel = document.getElementById("upload-label");
const previewImage = document.getElementById("preview-image");
const uploadPlaceholder = document.getElementById("upload-placeholder");
const analyzeUploadBtn = document.getElementById("analyze-upload-btn");

const resultCard = document.getElementById("result-card");
const resultBadge = document.getElementById("result-badge");
const resultTitle = document.getElementById("result-title");
const resultMethod = document.getElementById("result-method");
const resultReasonBox = document.getElementById("result-reason-box");
const resultReason = document.getElementById("result-reason");
const tipsList = document.getElementById("tips-list");

const captureCanvas = document.getElementById("capture-canvas");

// 0. 나이트 모드 초기화 및 토글
function applyTheme(theme) {
  const isDark = theme === "dark";
  document.body.classList.toggle("dark", isDark);
  if (themeToggleBtn) {
    themeToggleBtn.textContent = isDark ? "☀️ 라이트 모드" : "🌙 나이트 모드";
  }
}

function initTheme() {
  const saved = localStorage.getItem("recycle-theme");
  if (saved === "dark" || saved === "light") {
    applyTheme(saved);
  } else {
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(prefersDark ? "dark" : "light");
  }
}

if (themeToggleBtn) {
  themeToggleBtn.addEventListener("click", () => {
    const nextTheme = document.body.classList.contains("dark") ? "light" : "dark";
    localStorage.setItem("recycle-theme", nextTheme);
    applyTheme(nextTheme);
  });
}

function setStatus(message, type) {
  if (!statusBar) return;
  statusBar.textContent = message;
  statusBar.className = "status-bar " + type;
}

function setBusy(busy) {
  isAnalyzing = busy;
  if (snapBtn) snapBtn.disabled = busy;
  if (retakeBtn) retakeBtn.disabled = busy;
  if (stopCamBtn) stopCamBtn.disabled = busy;
  if (analyzeCamBtn) {
    analyzeCamBtn.disabled = busy || !pendingCameraImage;
    analyzeCamBtn.textContent = busy ? "⏳ AI 분석 중..." : "🔍 AI 분석하기";
  }
  if (analyzeUploadBtn) {
    analyzeUploadBtn.disabled = busy || !pendingUploadImage;
    analyzeUploadBtn.textContent = busy ? "⏳ AI 분석 중..." : "🔍 AI 분석하기";
  }
  if (imageInput) imageInput.disabled = busy;
  if (uploadLabel) uploadLabel.classList.toggle("disabled", busy);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// 1. 페이지 열릴 때 백엔드 연결 자동 확인
async function checkServerConnection() {
  const targetUrl = (APPS_SCRIPT_URL || "").trim();
  if (!targetUrl || targetUrl.includes("여기에_앱스스크립트")) {
    setStatus("script.js 2번째 줄의 APPS_SCRIPT_URL에 /exec 배포 주소를 넣어주세요.", "error");
    return;
  }

  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      redirect: "follow"
    });
    const text = await res.text();
    const data = JSON.parse(text);

    if (data.ok && data.keyConfigured) {
      setStatus("AI 서버 연결 완료! 사진을 찍거나 올린 뒤 'AI 분석하기'를 눌러주세요.", "ready");
    } else if (data.ok && !data.keyConfigured) {
      setStatus(data.message || "Apps Script에 GEMINI_API_KEY가 등록되지 않았습니다.", "error");
    } else {
      setStatus("서버 응답을 확인하지 못했습니다.", "error");
    }
  } catch (err) {
    console.error("서버 연결 확인 실패:", err);
    setStatus("백엔드 연결 실패: Apps Script 배포 권한('모든 사용자')과 /exec 주소를 확인하세요.", "error");
  }
}

// 2. 카메라 켜기 (모바일 후면 카메라 우선)
async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus("이 브라우저는 카메라를 지원하지 않습니다. '사진 업로드'를 이용해 주세요.", "error");
    return;
  }

  startCamBtn.disabled = true;
  startCamBtn.textContent = "카메라 연결 중...";

  try {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
    } catch {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });
    }

    videoEl.srcObject = cameraStream;
    await videoEl.play();

    pendingCameraImage = null;
    webcamPlaceholder.classList.add("hidden");
    capturedImg.classList.add("hidden");
    videoEl.classList.remove("hidden");

    startCamBtn.classList.add("hidden");
    retakeBtn.classList.add("hidden");
    analyzeCamBtn.classList.add("hidden");
    snapBtn.classList.remove("hidden");
    stopCamBtn.classList.remove("hidden");

    setStatus("쓰레기를 화면에 맞추고 '사진 찍기' 버튼을 누르세요.", "ready");
  } catch (err) {
    console.error("카메라 오류:", err);
    setStatus("카메라 권한을 허용해 주세요. 안 되면 '사진 업로드' 탭을 이용하세요.", "error");
  } finally {
    startCamBtn.disabled = false;
    startCamBtn.textContent = "카메라 켜기";
  }
}

// 3. 카메라 끄기
function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  pendingCameraImage = null;
  videoEl.srcObject = null;
  videoEl.classList.add("hidden");
  capturedImg.classList.add("hidden");
  webcamPlaceholder.classList.remove("hidden");

  startCamBtn.classList.remove("hidden");
  snapBtn.classList.add("hidden");
  retakeBtn.classList.add("hidden");
  stopCamBtn.classList.add("hidden");
  analyzeCamBtn.classList.add("hidden");
}

// 4. 이미지 리사이즈 & JPEG 압축
function compressSourceToBase64(sourceEl, maxSize = 512, quality = 0.65) {
  const srcWidth = sourceEl.videoWidth || sourceEl.naturalWidth;
  const srcHeight = sourceEl.videoHeight || sourceEl.naturalHeight;

  if (!srcWidth || !srcHeight) {
    return null;
  }

  let width = srcWidth;
  let height = srcHeight;
  if (width > maxSize || height > maxSize) {
    if (width >= height) {
      height = Math.round((height * maxSize) / width);
      width = maxSize;
    } else {
      width = Math.round((width * maxSize) / height);
      height = maxSize;
    }
  }

  captureCanvas.width = width;
  captureCanvas.height = height;
  const ctx = captureCanvas.getContext("2d");
  ctx.drawImage(sourceEl, 0, 0, width, height);

  const dataUrl = captureCanvas.toDataURL("image/jpeg", quality);
  const base64 = dataUrl.split(",")[1];
  return { base64, mimeType: "image/jpeg", dataUrl };
}

// 5. 사진 찍기만 수행 (자동 분석 X -> 사용자가 직접 분석 버튼 클릭)
function takeSnapshot() {
  if (!cameraStream || isAnalyzing) return;

  const compressed = compressSourceToBase64(videoEl);
  if (!compressed) {
    setStatus("카메라 화면을 불러오는 중입니다. 1초 뒤 다시 눌러주세요.", "error");
    return;
  }

  pendingCameraImage = compressed;
  capturedImg.src = compressed.dataUrl;
  videoEl.classList.add("hidden");
  capturedImg.classList.remove("hidden");

  snapBtn.classList.add("hidden");
  retakeBtn.classList.remove("hidden");
  analyzeCamBtn.classList.remove("hidden");
  analyzeCamBtn.disabled = false;

  setStatus("사진이 촬영되었습니다. 아래 'AI 분석하기' 버튼을 눌러주세요.", "ready");
}

// 6. 다시 찍기
function retakePhoto() {
  if (isAnalyzing) return;
  pendingCameraImage = null;

  if (!cameraStream) {
    startCamera();
    return;
  }
  capturedImg.classList.add("hidden");
  videoEl.classList.remove("hidden");
  retakeBtn.classList.add("hidden");
  analyzeCamBtn.classList.add("hidden");
  snapBtn.classList.remove("hidden");

  setStatus("다시 쓰레기를 비추고 '사진 찍기' 버튼을 누르세요.", "ready");
}

// 7. Apps Script로 이미지 전송 및 결과 수신
async function sendToAI(imageData) {
  if (isAnalyzing) return;

  if (!imageData || !imageData.base64) {
    setStatus("먼저 사진을 찍거나 선택해 주세요.", "error");
    return;
  }

  const targetUrl = (APPS_SCRIPT_URL || "").trim();
  if (!targetUrl || targetUrl.includes("여기에_앱스스크립트")) {
    setStatus("script.js 2번째 줄의 APPS_SCRIPT_URL에 배포 주소를 넣어주세요.", "error");
    return;
  }

  setBusy(true);
  setStatus("AI가 쓰레기 재질과 상태를 분석하는 중입니다... (2~5초 소요)", "loading");

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        imageBase64: imageData.base64,
        mimeType: imageData.mimeType
      })
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      console.error("서버 원본 응답:", rawText);
      throw new Error(
        "서버가 JSON을 반환하지 않았습니다. Apps Script '새 버전' 배포와 '모든 사용자' 권한을 확인하세요."
      );
    }

    if (!data.ok || !data.result) {
      throw new Error(data.error || "AI 응답 형식이 올바르지 않습니다.");
    }

    renderResult(data.result);
    const sec = data.elapsedMs ? ` (${(data.elapsedMs / 1000).toFixed(1)}초)` : "";
    setStatus("분석이 완료되었습니다!" + sec, "ready");

    resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    console.error("API 오류:", err);
    const msg = err && err.message ? err.message : "알 수 없는 오류";
    setStatus("판별 실패: " + msg, "error");
    renderError(msg);
  } finally {
    setBusy(false);
  }
}

// 8. 결과 카드 출력
function renderResult(res) {
  const allowedTypes = ["recycle", "general", "special", "neutral"];
  const cardType = allowedTypes.includes(res.type) ? res.type : "neutral";

  resultCard.className = "result-card " + cardType;
  resultBadge.className = "badge " + cardType;
  resultBadge.textContent = res.category || "분류 결과";
  resultTitle.textContent = res.itemName || "판별 완료";
  resultMethod.textContent = res.method || "배출 안내가 없습니다.";

  if (res.reason) {
    resultReason.textContent = res.reason;
    resultReasonBox.classList.remove("hidden");
  } else {
    resultReasonBox.classList.add("hidden");
  }

  if (Array.isArray(res.tips) && res.tips.length > 0) {
    tipsList.innerHTML = res.tips
      .map((tip) => `<li>✓ ${escapeHtml(tip)}</li>`)
      .join("");
  } else {
    tipsList.innerHTML = `<li class="empty-text">추가 주의사항이 없습니다.</li>`;
  }
}

// 오류 발생 시 결과 카드에도 원인 표시
function renderError(errorMessage) {
  resultCard.className = "result-card general";
  resultBadge.className = "badge general";
  resultBadge.textContent = "오류 발생";
  resultTitle.textContent = "분석 결과를 가져오지 못했습니다";
  resultMethod.textContent = errorMessage;
  resultReasonBox.classList.add("hidden");
  tipsList.innerHTML = `<li class="empty-text">위 오류 메시지를 확인하거나 다시 시도해 주세요.</li>`;
}

// 9. 사진 업로드 선택 (자동 분석 X -> 미리보기만 띄우고 분석 버튼 활성화)
imageInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file || isAnalyzing) return;

  pendingUploadImage = null;
  analyzeUploadBtn.disabled = true;

  const reader = new FileReader();
  reader.onload = (e) => {
    const tempImg = new Image();
    tempImg.onload = () => {
      const compressed = compressSourceToBase64(tempImg);
      if (!compressed) {
        setStatus("이미지를 읽지 못했습니다. 다른 사진으로 시도해 주세요.", "error");
        return;
      }
      pendingUploadImage = compressed;
      previewImage.src = compressed.dataUrl;
      previewImage.classList.remove("hidden");
      uploadPlaceholder.classList.add("hidden");

      analyzeUploadBtn.disabled = false;
      setStatus("사진이 준비되었습니다. 아래 'AI 분석하기' 버튼을 눌러주세요.", "ready");
    };
    tempImg.onerror = () => {
      setStatus("지원하지 않는 이미지 형식입니다.", "error");
    };
    tempImg.src = e.target.result;
  };
  reader.readAsDataURL(file);

  event.target.value = "";
});

// 10. 탭 전환 & 버튼 이벤트
tabCamera.addEventListener("click", () => {
  tabCamera.classList.add("active");
  tabUpload.classList.remove("active");
  cameraSection.classList.remove("hidden");
  uploadSection.classList.add("hidden");
});

tabUpload.addEventListener("click", () => {
  stopCamera();
  tabUpload.classList.add("active");
  tabCamera.classList.remove("active");
  uploadSection.classList.remove("hidden");
  cameraSection.classList.add("hidden");
});

startCamBtn.addEventListener("click", startCamera);
snapBtn.addEventListener("click", takeSnapshot);
retakeBtn.addEventListener("click", retakePhoto);
stopCamBtn.addEventListener("click", stopCamera);

analyzeCamBtn.addEventListener("click", () => sendToAI(pendingCameraImage));
analyzeUploadBtn.addEventListener("click", () => sendToAI(pendingUploadImage));

// 초기화
initTheme();
checkServerConnection();
