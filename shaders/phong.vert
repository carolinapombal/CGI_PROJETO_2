#version 300 es

layout(location = 0) in vec4 a_position;
layout(location = 1) in vec3 a_normal;

uniform mat4 u_model_view;
uniform mat4 u_projection;
uniform mat3 u_normal_matrix;   // inverse transpose of the model-view

out vec3 v_pos;      // camera coordinates
out vec3 v_normal;   // camera coordinates

void main() {
    vec4 p = u_model_view * a_position;
    v_pos = p.xyz;
    v_normal = u_normal_matrix * a_normal;
    gl_Position = u_projection * p;
}
