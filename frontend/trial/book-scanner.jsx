import React, { useEffect, useRef, useState } from 'react';
import { getBookCode } from './book-code.js';

export default function BookScanner({ onDetected, onClose }) {
  const preview = useRef(null);
  const [status, setStatus] = useState('Starting camera…');

  useEffect(() => {
    let active = true;
    let stream;
    let controls;

    function stop() {
      active = false;
      try {
        if (controls) Promise.resolve(controls.stop()).catch(() => {});
      } catch {
        // The tracks still need to be released if the reader has already stopped.
      } finally {
        controls = undefined;
        stream?.getTracks().forEach(track => track.stop());
      }
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setStatus('Camera access is unavailable here. You can enter the ISBN by hand.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stop();
          return;
        }
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        if (!active) return;
        const formats = [BarcodeFormat.QR_CODE, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A, BarcodeFormat.UPC_E];
        const reader = new BrowserMultiFormatReader(new Map([[DecodeHintType.POSSIBLE_FORMATS, formats]]));
        setStatus('Hold the code steady in view.');
        controls = await reader.decodeFromStream(stream, preview.current, (result, _error, scannerControls) => {
          if (!active || !result) return;
          const code = getBookCode(result.getText(), BarcodeFormat[result.getBarcodeFormat()]);
          if (!code) {
            setStatus('This code has no ISBN. Try the printed barcode.');
            return;
          }
          controls = scannerControls;
          stop();
          onDetected(code);
        });
        if (!active) stop();
      } catch (error) {
        if (!active) return;
        stop();
        if (error.name === 'NotAllowedError') {
          setStatus('Camera permission was denied. You can enter the ISBN by hand.');
        } else {
          setStatus('The camera could not start. You can enter the ISBN by hand.');
        }
      }
    }

    function handleVisibility() {
      if (document.hidden) {
        stop();
        setStatus('Camera paused. Close the scanner to try again.');
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', stop);
    start();
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [onDetected]);

  return <div className="scanner">
    <video ref={preview} autoPlay muted playsInline aria-label="Camera preview" />
    <p className="status" role="status">{status}</p>
    <button type="button" onClick={onClose}>Close scanner</button>
  </div>;
}
