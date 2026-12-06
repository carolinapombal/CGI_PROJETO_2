#version 300 es

precision highp float;

const int MAX_LIGHTS = 8;

struct LightInfo {
    vec3 ambient;       // 0..255 (as given by dat.gui)
    vec3 diffuse;       // 0..255
    vec3 specular;      // 0..255
    vec4 position;      // camera coordinates; w = 0 for a directional light
    vec3 axis;          // spotlights: where the light points (camera coordinates)
    float aperture;     // spotlights: half-angle of the cone, in degrees (0: not a spotlight)
    float cutoff;       // spotlights: the exponent
};

struct MaterialInfo {
    vec3 Ka;
    vec3 Kd;
    vec3 Ks;
    float shininess;
};

uniform int u_n_lights;
uniform LightInfo u_lights[MAX_LIGHTS];
uniform MaterialInfo u_material;

uniform bool u_lit;         // false: flat colour
uniform vec4 u_color;

in vec3 v_pos;
in vec3 v_normal;

out vec4 frag_color;

void main() {
    if (!u_lit) {
        frag_color = u_color;
        return;
    }

    vec3 N = normalize(v_normal);
    if (!gl_FrontFacing) N = -N;            // back faces, when culling is off
    vec3 V = normalize(-v_pos);

    vec3 I = vec3(0.0);
    for (int i = 0; i < MAX_LIGHTS; i++) {
        if (i >= u_n_lights) break;
        LightInfo l = u_lights[i];

        vec3 L;
        float spot = 1.0;
        if (l.position.w == 0.0) {
            L = normalize(l.position.xyz);
        } else {
            L = normalize(l.position.xyz - v_pos);
            if (l.aperture > 0.0) {
                float c = dot(-L, normalize(l.axis));
                if (c < cos(radians(l.aperture))) continue;   // outside the cone
                spot = pow(c, l.cutoff);
            }
        }

        vec3 R = reflect(-L, N);
        float diff = max(dot(N, L), 0.0);
        float spec = diff > 0.0 ? pow(max(dot(R, V), 0.0), u_material.shininess) : 0.0;

        I += (l.ambient / 255.0) * u_material.Ka
           + spot * ((l.diffuse / 255.0) * u_material.Kd * diff
                   + (l.specular / 255.0) * u_material.Ks * spec);
    }
    frag_color = vec4(I, 1.0);
}
