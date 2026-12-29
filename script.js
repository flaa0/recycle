// [필수] Google Apps Script 웹 앱 배포 후 발급된 /exec URL을 여기에 붙여넣으세요!
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzUrgCEO6hRwexwm7eFZONfow5nA8ew3GYFOmM1B9rjRl8zA_-0RkmFnoKQd3ZkHbpWew/exec";

let cameraStream = null;
let isAnalyzing = false;

// DOM 요소
const statusBar = document.getElementById("status-bar");
const tabCamera = document.getElementById("tab-camera");
const tabUpload = document.getElementById("tab-upload");
const cameraSection = document.getElementById("camera-section");
const uploadSection = document.getElementById("upload-section");

const videoEl = document.getElementById("webcam-video");
const capturedImg = document.getElementById("captured-image");
const webcamPlaceholder = document.getElementById("webcam-placeholder");
const startCamBtn = document.getElementById("start-cam-btn");
const captureBtn = document.getElementById("capture-btn");
const retakeBtn = document.getElementById("retake-btn");
const stopCamBtn = document.getElementById("stop-cam-btn");

const imageInput = document.getElementById("image-input");
const previewImage = document.getElementById("preview-image");
const uploadPlaceholder = document.getElementById("upload-placeholder");

const resultCard = document.getElementById("result-card");
const resultBadge = document.getElementById("result-badge");
const resultTitle = document.getElementById("result-title");
const resultMethod = document.getElementById("result-method");
const resultReasonBox = document.getElementById("result-reason-box");
const resultReason = document.getElementById("result-reason");
const tipsList = document.getElementById("tips-list");

const captureCanvas = document.getElementById("capture-canvas");

function setStatus(message, type) {
  statusBar.textContent = message;
  statusBar.className = "status-bar " + type;
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// 1. 카메라 켜기 (모바일 후면 카메라 우선)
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

    webcamPlaceholder.classList.add("hidden");
    capturedImg.classList.add("hidden");
    videoEl.classList.remove("hidden");

    startCamBtn.classList.add("hidden");
    retakeBtn.classList.add("hidden");
    captureBtn.classList.remove("hidden");
    stopCamBtn.classList.remove("hidden");

    setStatus("쓰레기를 화면 중앙에 맞추고 '촬영하고 AI 판별하기'를 누르세요.", "ready");
  } catch (err) {
    console.error("카메라 오류:", err);
    setStatus("카메라 권한을 허용해 주세요. 안 되면 '사진 업로드' 탭을 이용하세요.", "error");
  } finally {
    startCamBtn.disabled = false;
    startCamBtn.textContent = "카메라 켜기";
  }
}

// 2. 카메라 끄기
function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }
  videoEl.srcObject = null;
  videoEl.classList.add("hidden");
  capturedImg.classList.add("hidden");
  webcamPlaceholder.classList.remove("hidden");

  startCamBtn.classList.remove("hidden");
  captureBtn.classList.add("hidden");
  retakeBtn.classList.add("hidden");
  stopCamBtn.classList.add("hidden");
}

// 3. 이미지 리사이즈 & JPEG 압축
function compressSourceToBase64(sourceEl, maxSize = 800, quality = 0.8) {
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

// 4. 카메라 화면 촬영 후 판별 실행
async function captureAndAnalyze() {
  if (!cameraStream || isAnalyzing) return;

  const compressed = compressSourceToBase64(videoEl);
  if (!compressed) {
    setStatus("카메라 화면을 불러오는 중입니다. 1초 뒤 다시 눌러주세요.", "error");
    return;
  }

  capturedImg.src = compressed.dataUrl;
  videoEl.classList.add("hidden");
  capturedImg.classList.remove("hidden");
  captureBtn.classList.add("hidden");
  retakeBtn.classList.remove("hidden");

  await sendToAI(compressed.base64, compressed.mimeType);
}

// 5. 다시 찍기
function retakePhoto() {
  if (!cameraStream) {
    startCamera();
    return;
  }
  capturedImg.classList.add("hidden");
  videoEl.classList.remove("hidden");
  retakeBtn.classList.add("hidden");
  captureBtn.classList.remove("hidden");
  setStatus("다시 쓰레기를 비추고 촬영 버튼을 누르세요.", "ready");
}

// 6. Apps Script로 이미지 전송 및 결과 수신
async function sendToAI(imageBase64, mimeType) {
  if (isAnalyzing) return;

  const targetUrl = (APPS_SCRIPT_URL || "").trim();
  if (!targetUrl || targetUrl.includes("여기에_앱스스크립트")) {
    setStatus("script.js 맨 위의 APPS_SCRIPT_URL에 배포 주소를 먼저 넣어주세요.", "error");
    return;
  }

  isAnalyzing = true;
  captureBtn.disabled = true;
  retakeBtn.disabled = true;
  setStatus("AI가 쓰레기 재질과 상태를 분석하는 중입니다... (2~4초 소요)", "loading");

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        imageBase64: imageBase64,
        mimeType: mimeType
      })
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      console.error("서버 원본 응답:", rawText);
      throw new Error("서버가 올바른 JSON을 반환하지 않았습니다. Apps Script 배포 권한('모든 사용자')과 /exec 주소를 확인해 주세요.");
    }

    if (!data.ok || !data.result) {
      throw new Error(data.error || "AI 응답 형식이 올바르지 않습니다.");
    }

    renderResult(data.result);
    setStatus("분석이 완료되었습니다!", "ready");
  } catch (err) {
    console.error("API 오류:", err);
    setStatus("판별 실패: " + err.message, "error");
  } finally {
    isAnalyzing = false;
    captureBtn.disabled = false;
    retakeBtn.disabled = false;
  }
}

// 7. 결과 카드 및 체크사항 출력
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

// 8. 사진 업로드 이벤트 (onload를 src 지정보다 먼저 연결)
imageInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file || isAnalyzing) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    previewImage.onload = async () => {
      const compressed = compressSourceToBase64(previewImage);
      if (!compressed) {
        setStatus("이미지를 읽지 못했습니다. 다른 사진으로 시도해 주세요.", "error");
        return;
      }
      await sendToAI(compressed.base64, compressed.mimeType);
    };
    previewImage.onerror = () => {
      setStatus("지원하지 않는 이미지 형식입니다.", "error");
    };

    previewImage.src = e.target.result;
    previewImage.classList.remove("hidden");
    uploadPlaceholder.classList.add("hidden");
  };
  reader.readAsDataURL(file);

  event.target.value = "";
});

// 9. 탭 전환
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
captureBtn.addEventListener("click", captureAndAnalyze);
retakeBtn.addEventListener("click", retakePhoto);
stopCamBtn.addEventListener("click", stopCamera);
