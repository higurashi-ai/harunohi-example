#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform sampler2D uPhoto;
uniform float uPhotoAspect;
uniform float uViewAspect;
uniform float uFocus;
uniform vec2 uPointer;
uniform vec2 uPressPoint;
uniform float uPressAge;
varying vec2 vUv;

void main() {
  vec2 offset = vUv - uPressPoint;
  float distanceFromPress = length(offset * vec2(uViewAspect, 1.0));
  float ripple = exp(-abs(distanceFromPress - uPressAge * 1.9) * 17.0) * (1.0 - uPressAge);
  vec2 uv = 0.5 + (vUv - 0.5) * (1.0 - 0.06 * uFocus);
  uv += (uPointer - 0.5) * 0.055 * uFocus + offset * ripple * 0.027;
  vec2 visible = min(vec2(uViewAspect / uPhotoAspect, uPhotoAspect / uViewAspect), vec2(1.0));
  vec3 photo = texture2D(uPhoto, 0.5 + (uv - 0.5) * visible).rgb;

  vec2 fromPointer = (vUv - uPointer) * vec2(uViewAspect, 1.0);
  float light = exp(-dot(fromPointer, fromPointer) * 3.6) * uFocus * 0.18;
  float glint = exp(-abs(vUv.y - 0.95) * 22.0) * light;
  vec3 color = mix(photo, vec3(1.0), light + glint * 0.48);
  color = mix(color, vec3(0.910, 0.843, 0.769), ripple * 0.34);
  gl_FragColor = vec4(color, 1.0);
}
