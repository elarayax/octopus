export function createLiveKitMicProcessor(meterRef, initialGain) {
  let source;
  let gain;
  let analyser;
  let frame;
  let volume = initialGain;

  const processor = {
    name: 'octopus-microphone-gain',
    async init({ track, audioContext }) {
      source = audioContext.createMediaStreamSource(new MediaStream([track]));
      gain = audioContext.createGain();
      gain.gain.value = volume;
      analyser = audioContext.createAnalyser();
      const output = audioContext.createMediaStreamDestination();
      source.connect(gain).connect(analyser).connect(output);
      processor.processedTrack = output.stream.getAudioTracks()[0];

      const samples = new Float32Array(analyser.fftSize);
      const updateMeter = () => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        if (meterRef.current) meterRef.current.style.width = `${Math.min(100, peak * 100)}%`;
        frame = requestAnimationFrame(updateMeter);
      };
      frame = requestAnimationFrame(updateMeter);
    },
    async restart(options) {
      await processor.destroy();
      await processor.init(options);
    },
    async destroy() {
      cancelAnimationFrame(frame);
      source?.disconnect();
      gain?.disconnect();
      analyser?.disconnect();
      processor.processedTrack?.stop();
      processor.processedTrack = undefined;
      if (meterRef.current) meterRef.current.style.width = '0%';
      source = gain = analyser = undefined;
    },
    setGain(value) {
      volume = value;
      if (gain) gain.gain.value = value;
    },
  };
  return processor;
}
