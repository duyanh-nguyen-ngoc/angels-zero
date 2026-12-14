// @ts-check
// ANGELS ZERO - display-referred greyout / tunnel / redout post pass.
// Full-screen quad: no depth read/write and no logdepthbuf chunks by design
// (the logdepth rule targets scene ShaderMaterials, not post-process quads).
// Ascending smoothstep edges only; no reversed edges, no pow(x, 2.0) on D3D11.
export const GForceShader = {
  uniforms() {
    return {
      tDiffuse: { value: null },
      uPerfusion: { value: 1 },
      uAspect: { value: 16 / 9 },
      uPulse: { value: 0 },
      uWake: { value: 0 },
      uStrength: { value: 1 },
      uBlackout: { value: 0 }
    };
  },
  vertexShader: `varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse;
    uniform float uPerfusion, uAspect, uPulse, uWake, uStrength, uBlackout;
    varying vec2 vUv;
    void main() {
      vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
      float d = length(p) / (0.5 * length(vec2(uAspect, 1.0)));
      vec4 s = texture2D(tDiffuse, vUv); vec3 c = s.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float grey = 1.0 - smoothstep(0.35, 0.72, uPerfusion);
      float tun = 1.0 - smoothstep(0.24, 0.55, uPerfusion);
      c = mix(c, vec3(l), grey * uStrength);
      c *= 1.0 - 0.20 * grey * uStrength;
      float r0 = mix(1.25, 0.08, tun) - 0.04 * uPulse;
      float vig = smoothstep(r0 - 0.30, r0 + 0.02, d);
      c *= 1.0 - vig * clamp(tun * 1.15, 0.0, 1.0) * uStrength;
      float red = smoothstep(1.10, 1.45, uPerfusion) * uStrength;
      vec3 crimson = vec3(l * 0.9 + 0.12, l * 0.08, l * 0.07);
      c = mix(c, crimson, red * 0.8);
      c *= 1.0 - 0.45 * red * smoothstep(0.4, 1.0, d);
      c = mix(c, vec3(l * 0.6), uWake);
      c *= 1.0 - uBlackout;
      gl_FragColor = vec4(max(c, 0.0), s.a);
    }`
};
