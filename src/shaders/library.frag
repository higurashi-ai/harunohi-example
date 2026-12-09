#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uViewSize;
uniform float uCycle;
varying vec2 vUv;

vec2 rotate(vec2 point, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(c * point.x - s * point.y, s * point.x + c * point.y);
}

float outline(float distanceToEdge) {
  return 1.0 - smoothstep(0.7, 1.7, abs(distanceToEdge));
}

float triangle(vec2 point, float radius) {
  return max(abs(point.x) * 0.866 + point.y * 0.5, -point.y) - radius * 0.5;
}

void main() {
  float scale = clamp(uViewSize.x / 600.0, 0.8, 1.0);
  vec2 position = vUv * uViewSize / scale;
  float angle = uCycle * 6.2831853;

  // Each layer translates by one full tile, so its endpoints meet at the seam.
  vec2 tileSize = vec2(312.0, 248.0);
  vec2 tile = fract(position / tileSize + vec2(-uCycle, uCycle)) * tileSize;
  vec2 square = abs(rotate(tile - vec2(69.0, 58.0), angle + 0.26));
  float squareEdge = outline(max(square.x, square.y) - 15.0);
  vec2 tip = rotate(tile - vec2(245.0, 65.0), -angle - 0.3);
  float triangleEdge = outline(triangle(tip, 25.0));
  float ring = outline(length(tile - vec2(216.0, 182.0)) - 19.0);
  vec2 line = rotate(tile - vec2(103.0, 157.0), -0.65);
  float dash = 1.0 - smoothstep(0.7, 1.7, length(vec2(max(abs(line.x) - 18.0, 0.0), line.y)));

  vec2 detailSize = vec2(163.0, 129.0);
  vec2 detail = fract(position / detailSize + vec2(uCycle, -uCycle)) * detailSize;
  float dot = 1.0 - smoothstep(2.0, 3.0, length(detail - vec2(39.0, 85.0)));
  vec2 marker = abs(detail - vec2(113.0, 34.0));
  float diamond = 1.0 - smoothstep(4.0, 5.5, marker.x + marker.y);

  float opacity = max(max(squareEdge, triangleEdge) * 0.30, ring * 0.24);
  opacity = max(opacity, max(dash, dot) * 0.21);
  opacity = max(opacity, diamond * 0.17);
  vec3 brown = vec3(0.455, 0.294, 0.196);
  gl_FragColor = vec4(mix(vec3(1.0), brown, opacity), 1.0);
}
