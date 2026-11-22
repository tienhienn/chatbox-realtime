/**
 * WebRTC Media, Camera Switching & Mobile Compatibility Utilities
 * Hỗ trợ tối ưu cho iOS Safari, Chrome iOS, Android Chrome và In-App Browsers (Zalo, Messenger...)
 */

/**
 * Phát hiện trình duyệt trong ứng dụng (In-App Browser / WebView) và hệ điều hành di động
 */
export function detectInAppBrowser(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
) {
  const ua = String(userAgent || '');
  const isZalo = /Zalo/i.test(ua);
  const isFacebook = /FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua);
  const isInstagram = /Instagram/i.test(ua);
  const isTikTok = /BytedanceWebview|musical_ly|TikTok/i.test(ua);
  const isLine = /Line\//i.test(ua);

  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' &&
      navigator.platform === 'MacIntel' &&
      navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isInApp = isZalo || isFacebook || isInstagram || isTikTok || isLine;

  const appName = isZalo
    ? 'Zalo'
    : isFacebook
    ? 'Facebook/Messenger'
    : isInstagram
    ? 'Instagram'
    : isTikTok
    ? 'TikTok'
    : isLine
    ? 'Line'
    : 'ứng dụng này';

  const recommendedBrowser = isIOS ? 'Safari' : 'Chrome';
  const guidanceMessage = `Trình duyệt trong ${appName} hạn chế quyền Camera/Micro. Vui lòng mở liên kết bằng ${recommendedBrowser} để gọi video ổn định.`;

  return {
    isInApp,
    isZalo,
    isIOS,
    isAndroid,
    appName,
    recommendedBrowser,
    guidanceMessage,
  };
}

/**
 * Tìm RTCRtpSender của luồng video trên RTCPeerConnection một cách an toàn
 * (Hỗ trợ cả khi sender.track tạm thời bằng null hoặc qua getTransceivers)
 */
export function findVideoSender(pc) {
  if (!pc) return null;

  if (typeof pc.getSenders === 'function') {
    const senders = pc.getSenders() || [];
    const directSender = senders.find((s) => s?.track && s.track.kind === 'video');
    if (directSender) return directSender;
  }

  if (typeof pc.getTransceivers === 'function') {
    const transceivers = pc.getTransceivers() || [];
    const videoTransceiver = transceivers.find(
      (t) =>
        t?.receiver?.track?.kind === 'video' ||
        t?.sender?.track?.kind === 'video'
    );
    if (videoTransceiver?.sender) return videoTransceiver.sender;
  }

  return null;
}

/**
 * Hợp nhất track từ sự kiện pc.ontrack vào MediaStream mới để React luôn nhận diện thay đổi
 * khi track thứ 2 (video sau audio) được thêm vào trên Unified Plan (iOS Safari / Android Chrome).
 */
export function mergeRemoteTrackIntoStream(
  currentStream,
  event,
  StreamCtor = globalThis.MediaStream
) {
  const trackMap = new Map();

  const addTrackSafe = (track) => {
    if (!track || track.readyState === 'ended') return;
    // Nếu có track mới cùng kind nhưng khác id và track cũ đã ended thì thay thế
    for (const [id, existing] of trackMap.entries()) {
      if (existing.kind === track.kind && existing.readyState === 'ended' && id !== track.id) {
        trackMap.delete(id);
      }
    }
    trackMap.set(track.id || `${track.kind}_${trackMap.size}`, track);
  };

  if (currentStream && typeof currentStream.getTracks === 'function') {
    currentStream.getTracks().forEach(addTrackSafe);
  }

  const incomingStream = event?.streams?.[0];
  if (incomingStream && typeof incomingStream.getTracks === 'function') {
    incomingStream.getTracks().forEach(addTrackSafe);
  }

  if (event?.track) {
    addTrackSafe(event.track);
  }

  const tracks = Array.from(trackMap.values());
  if (typeof StreamCtor === 'function') {
    return new StreamCtor(tracks);
  }
  return incomingStream || currentStream || null;
}

/**
 * Gắn MediaStream vào phần tử <video> hoặc <audio> đúng chuẩn mobile (playsInline, muted, xử lý autoplay)
 */
export function attachMediaStreamToElement(mediaEl, stream, options = {}) {
  if (!mediaEl || !stream) return;
  const { muted = false, onAutoplayBlocked = null } = options;

  mediaEl.muted = Boolean(muted);
  mediaEl.playsInline = true;

  if (mediaEl.srcObject !== stream) {
    mediaEl.srcObject = stream;
  }

  if (typeof mediaEl.play === 'function') {
    const playPromise = mediaEl.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (typeof onAutoplayBlocked === 'function') {
            onAutoplayBlocked(false);
          }
        })
        .catch((err) => {
          // AbortError xảy ra bình thường khi luồng mới ghi đè yêu cầu play() đang chờ
          if (err?.name === 'NotAllowedError' && typeof onAutoplayBlocked === 'function') {
            onAutoplayBlocked(true);
          }
        });
    }
  }
}

/**
 * Xác định facingMode thực tế từ video track hoặc state hiện tại
 */
export function resolveCurrentFacingMode(videoTrack, fallbackFacingMode = 'user') {
  const settingsFacing = videoTrack?.getSettings?.()?.facingMode;
  if (settingsFacing === 'user' || settingsFacing === 'environment') {
    return settingsFacing;
  }
  return fallbackFacingMode === 'environment' ? 'environment' : 'user';
}

/**
 * Yêu cầu video stream mới theo danh sách constraints giảm dần độ chặt
 * (Tương thích camera trước/sau có độ phân giải khác nhau trên iOS Safari & Android)
 */
async function acquireCameraWithFallback(mediaDevices, targetFacingMode, preferExact = true) {
  const attempts = preferExact
    ? [
        {
          audio: false,
          video: {
            facingMode: { exact: targetFacingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: {
            facingMode: { exact: targetFacingMode },
          },
        },
      ]
    : [
        {
          audio: false,
          video: {
            facingMode: { ideal: targetFacingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        {
          audio: false,
          video: {
            facingMode: targetFacingMode,
          },
        },
      ];

  let lastError = null;
  for (const constraints of attempts) {
    try {
      const stream = await mediaDevices.getUserMedia(constraints);
      const track = stream?.getVideoTracks?.()?.[0];
      if (track) {
        return { stream, track };
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Không thể mở camera với hướng đã chọn.');
}

/**
 * Chuyển đổi camera trước/sau ngay lập tức (không tắt camera, không làm ngắt RTCPeerConnection)
 * Xử lý đặc thù iOS Safari (giải phóng camera hiện tại khi phần cứng khóa đơn luồng và tự khôi phục nếu lỗi).
 */
export async function switchCameraTrack({
  currentStream,
  pc,
  currentFacingMode = 'user',
  isSwitchingRef,
  mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : null,
  StreamCtor = globalThis.MediaStream,
  onTrackEnded = null,
}) {
  if (isSwitchingRef?.current) {
    return { switched: false, reason: 'BUSY' };
  }
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    return {
      switched: false,
      reason: 'UNSUPPORTED',
      message: 'Trình duyệt không hỗ trợ chuyển đổi camera.',
    };
  }

  if (isSwitchingRef) {
    isSwitchingRef.current = true;
  }

  const currentVideoTrack = currentStream?.getVideoTracks?.()?.[0] || null;
  const audioTracks = currentStream?.getAudioTracks?.() || [];
  const resolvedCurrentFacing = resolveCurrentFacingMode(currentVideoTrack, currentFacingMode);
  const nextFacingMode = resolvedCurrentFacing === 'user' ? 'environment' : 'user';
  const previousDeviceId = currentVideoTrack?.getSettings?.()?.deviceId || null;

  // Quan trọng: Gỡ onended khỏi track cũ TRƯỚC khi gọi getUserMedia để tránh việc OS tự ngắt
  // track cũ làm kích hoạt listener onended -> set isVideoOff = true
  if (currentVideoTrack) {
    currentVideoTrack.onended = null;
  }

  let newVideoTrack = null;
  let oldTrackStoppedEarly = false;

  try {
    // Bước 1: Thử mở camera mới với facingMode exact trước khi dừng track cũ
    try {
      const acquired = await acquireCameraWithFallback(mediaDevices, nextFacingMode, true);
      newVideoTrack = acquired.track;
    } catch (firstErr) {
      // Bước 2 (Đặc thù iOS Safari & một số thiết bị Android):
      // Phần cứng không cho mở camera thứ 2 khi camera hiện tại chưa được giải phóng.
      if (currentVideoTrack && currentVideoTrack.readyState !== 'ended') {
        try {
          currentVideoTrack.stop();
          oldTrackStoppedEarly = true;
        } catch (_) {}
        // Chờ ngắn để driver camera trên iOS/Android giải phóng lock phần cứng
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      try {
        const acquiredExact = await acquireCameraWithFallback(mediaDevices, nextFacingMode, true);
        newVideoTrack = acquiredExact.track;
      } catch (_) {
        const acquiredIdeal = await acquireCameraWithFallback(mediaDevices, nextFacingMode, false);
        newVideoTrack = acquiredIdeal.track;
      }
    }

    if (!newVideoTrack) {
      throw new Error('Không lấy được video track mới.');
    }

    // Kiểm tra nếu thiết bị chỉ có 1 camera duy nhất (trả về lại đúng camera cũ khi dùng ideal)
    const newSettings = newVideoTrack.getSettings?.() || {};
    if (
      !oldTrackStoppedEarly &&
      previousDeviceId &&
      newSettings.deviceId &&
      newSettings.deviceId === previousDeviceId &&
      newSettings.facingMode &&
      newSettings.facingMode === resolvedCurrentFacing
    ) {
      try {
        newVideoTrack.stop();
      } catch (_) {}
      if (typeof onTrackEnded === 'function' && currentStream) {
        onTrackEnded(currentStream);
      }
      return {
        switched: false,
        reason: 'SINGLE_CAMERA',
        facingMode: resolvedCurrentFacing,
        isVideoOff: false,
        cameraEnabled: true,
        stream: currentStream,
        message: 'Thiết bị chỉ có một camera hoặc không hỗ trợ đổi camera.',
      };
    }

    // Bước 3: Luôn giữ camera ở trạng thái BẬT khi người dùng chủ động nhấn "Đổi cam"
    newVideoTrack.enabled = true;

    // Bước 4: Thay thế track trên RTCRtpSender mà không cần tạo lại offer hay ngắt kết nối
    const videoSender = findVideoSender(pc);
    if (videoSender && typeof videoSender.replaceTrack === 'function') {
      await videoSender.replaceTrack(newVideoTrack);
    } else if (pc && typeof pc.addTrack === 'function' && currentStream) {
      pc.addTrack(newVideoTrack, currentStream);
    }

    // Bước 5: Dừng video track cũ sau khi đã thay thế thành công
    if (currentVideoTrack && currentVideoTrack.id !== newVideoTrack.id && !oldTrackStoppedEarly) {
      try {
        currentVideoTrack.stop();
      } catch (_) {}
    }

    // Bước 6: Cập nhật stream mới giữ nguyên audio tracks + newVideoTrack
    let updatedStream;
    if (typeof StreamCtor === 'function') {
      updatedStream = new StreamCtor([...audioTracks, newVideoTrack]);
    } else if (currentStream) {
      if (
        currentVideoTrack &&
        typeof currentStream.removeTrack === 'function' &&
        currentVideoTrack.id !== newVideoTrack.id
      ) {
        currentStream.removeTrack(currentVideoTrack);
      }
      if (typeof currentStream.addTrack === 'function') {
        currentStream.addTrack(newVideoTrack);
      }
      updatedStream = currentStream;
    }

    if (typeof onTrackEnded === 'function' && updatedStream) {
      onTrackEnded(updatedStream);
    }

    return {
      switched: true,
      stream: updatedStream,
      videoTrack: newVideoTrack,
      facingMode: nextFacingMode,
      isVideoOff: false,
      cameraEnabled: true,
    };
  } catch (err) {
    // Bước 7: Khôi phục camera cũ nếu quá trình chuyển thất bại sau khi đã giải phóng camera cũ
    const oldTrackDead =
      !currentVideoTrack || oldTrackStoppedEarly || currentVideoTrack.readyState === 'ended';

    if (oldTrackDead) {
      try {
        const recovered = await acquireCameraWithFallback(mediaDevices, resolvedCurrentFacing, false);
        const recoveredTrack = recovered.track;
        recoveredTrack.enabled = true;

        const videoSender = findVideoSender(pc);
        if (videoSender && typeof videoSender.replaceTrack === 'function') {
          await videoSender.replaceTrack(recoveredTrack);
        }

        const recoveredStream =
          typeof StreamCtor === 'function'
            ? new StreamCtor([...audioTracks, recoveredTrack])
            : currentStream;

        if (typeof onTrackEnded === 'function' && recoveredStream) {
          onTrackEnded(recoveredStream);
        }

        return {
          switched: false,
          recovered: true,
          reason: err?.name || 'SWITCH_FAILED',
          facingMode: resolvedCurrentFacing,
          isVideoOff: false,
          cameraEnabled: true,
          stream: recoveredStream,
          error: err,
          message:
            err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
              ? 'Quyền truy cập camera bị từ chối.'
              : 'Thiết bị không hỗ trợ đổi camera. Đã giữ nguyên camera hiện tại.',
        };
      } catch (recoverErr) {
        return {
          switched: false,
          recovered: false,
          reason: err?.name || 'SWITCH_FAILED',
          facingMode: resolvedCurrentFacing,
          error: recoverErr || err,
          message: 'Không thể chuyển đổi hoặc khôi phục camera. Vui lòng kiểm tra quyền camera.',
        };
      }
    }

    // Track cũ vẫn còn sống -> gắn lại listener onended và giữ nguyên
    if (typeof onTrackEnded === 'function' && currentStream) {
      onTrackEnded(currentStream);
    }

    return {
      switched: false,
      recovered: true,
      reason: err?.name || 'SWITCH_FAILED',
      facingMode: resolvedCurrentFacing,
      isVideoOff: false,
      cameraEnabled: true,
      stream: currentStream,
      error: err,
      message:
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'Quyền truy cập camera bị từ chối.'
          : 'Thiết bị không hỗ trợ đổi camera hoặc camera sau không khả dụng.',
    };
  } finally {
    if (isSwitchingRef) {
      isSwitchingRef.current = false;
    }
  }
}
