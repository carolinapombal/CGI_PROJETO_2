import { loadShadersFromURLS, buildProgramFromSources, setupWebGL } from "../../libs/utils.js";
import { flatten, lookAt, ortho, perspective, vec3 } from "../../libs/MV.js";
import * as STACK from "../../libs/stack.js";

import * as CUBE from "../../libs/objects/cube.js";
import * as SPHERE from "../../libs/objects/sphere.js";
import * as CYLINDER from "../../libs/objects/cylinder.js";
import * as PYRAMID from "../../libs/objects/pyramid.js";
import * as TORUS from "../../libs/objects/torus.js";

import { node, leaf, find, count_primitives, draw, world, to_local, reparent } from "./scenegraph.js";

/** @type {HTMLCanvasElement} */
let canvas;
/** @type {WebGL2RenderingContext} */
let gl;

let program;
let four_views = true;   // true: quatro vistas; false: só uma
let current_view = 0;
let display_mode = 0;
let primitive_mode;
let black_lines = false;
let perspective_on = false;
const FOVY = 45;
let theta = 45;
let gamma = 35.26;

const PRIMITIVES = { cube: CUBE, sphere: SPHERE, cylinder: CYLINDER, pyramid: PYRAMID, torus: TORUS };

//LIMITS
const TURRET_MIN = -180, TURRET_MAX = 180;
const SHOULDER_MIN = -90, SHOULDER_MAX = 30;    // não atravessa o deck
const ELBOW_MIN = -150, ELBOW_MAX = 0;
const WRIST_MIN = -90, WRIST_MAX = 90;
const PAN_MIN = -170, PAN_MAX = 170;
const TILT_MIN = -60, TILT_MAX = 60;            // a câmara não olha para dentro do mastro


let scene;
let zoom = 3;           // half the height of the view, in world units
const TILE = 2;         // lado de cada quadrado, em metros
const N = 20;           // 20 x 20 quadrados = 40 m x 40 m
const DECK = 1;

const GROUND_A = [0.45, 0.75, 0.35, 1];
const GROUND_B = [0.10, 0.35, 0.12, 1];

const RADIOUS = 0.3; // raio da roda 
const WIDTH = 0.25;
const MAX_STEER = 35;
const STEER_SPEED = 60;
const WHEELBASE = 1;

const rover_state = {
    steer: 0,
    speed: 2,
    x: 0,
    z: 0,
    heading: 0,
    roll: 0,
}

//COLORS
const METAL = [0.6, 0.6, 0.6, 1];
const ARM_COLOUR = [0.9, 0.85, 0.75, 1];
const MAST_COLOUR = [0.15, 0.15, 0.17, 1];
const ROCK_COLOUR = [0.35, 0.22, 0.18, 1];
const BOX_COLOUR = [0.8, 0.55, 0.2, 1];

//BOX
const BOX_X = 0.6;
const BOX_Z = 0.6;
const BOX_H = 0.3;
const BOX_WALL = 0.03;

const GRAB_DISTANCE = 0.25;
let gripper_closed = false;
let held_rock = null;
let samples = 0;

// Rocks position: [x, z] on the floor, size [sx, sy, sz] , rotation Y
const ROCKS = [
    { p: [2.2, 0.3], s: [0.30, 0.20, 0.25], ry: 20 },
    { p: [3.0, -0.8], s: [0.25, 0.18, 0.35], ry: 70 },
    { p: [1.8, 2.5], s: [0.40, 0.25, 0.30], ry: 0 },
    { p: [-2.5, 1.5], s: [0.22, 0.20, 0.22], ry: 45 },
    { p: [-3.5, -2.0], s: [0.35, 0.22, 0.28], ry: 110 },
    { p: [0.5, -3.0], s: [0.28, 0.15, 0.38], ry: -30 },
    { p: [5.0, 3.5], s: [0.32, 0.24, 0.32], ry: 15 },
    { p: [-1.0, 4.5], s: [0.20, 0.16, 0.30], ry: 80 },
    { p: [6.5, -2.5], s: [0.38, 0.22, 0.26], ry: -60 },
    { p: [-5.5, 0.5], s: [0.26, 0.20, 0.34], ry: 35 },
];

const rock_nodes = [];

function build_rocks() {
    for (let i = 0; i < ROCKS.length; i++) {
        const r = ROCKS[i];
        rock_nodes.push(leaf("rock " + i, "sphere", ROCK_COLOUR,
            { t: [r.p[0], r.s[1] / 2, r.p[1]], s: r.s, r: [0, r.ry, 0] }));
    }
    return rock_nodes;
}

function build_ground() {
    const tiles = [];
    for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
            // centro do quadrado (i, j), com a grelha centrada na origem
            const x = (i - (N - 1) / 2) * TILE;
            const z = (j - (N - 1) / 2) * TILE;
            let color;
            if ((i + j) % 2 == 0)
                color = GROUND_A;
            else
                color = GROUND_B;
            tiles.push(leaf("tile " + i + "," + j, "cube", color,
                { t: [x, -0.05, z], s: [TILE, 0.1, TILE] }));
        }
    return node("ground", {}, tiles);
}


const ARM_RADIOUS = 0.15; // For the base
const ARM_BASE = [1.25 + ARM_RADIOUS, 0.6, 0];

function build_arm() {
    return node("turret", { t: ARM_BASE }, [
        leaf("turret base", "cylinder", METAL, { t: [0, 0.2, 0], s: [2 * ARM_RADIOUS, 0.4, 2 * ARM_RADIOUS] }),

        node("shoulder", { t: [0, 0.1, 0], r: [0, 0, -30] }, [
            leaf("shoulder joint", "cylinder", METAL, { r: [90, 0, 0], s: [0.12, 0.14, 0.12] }),
            leaf("upper arm", "cube", ARM_COLOUR, { t: [0, 0.4, 0], s: [0.07, 0.8, 0.07] }),

            node("elbow", { t: [0, 0.8, 0], r: [0, 0, -90] }, [
                leaf("elbow joint", "cylinder", METAL, { r: [90, 0, 0], s: [0.1, 0.12, 0.1] }),
                leaf("lower arm", "cube", ARM_COLOUR, { t: [0, 0.35, 0], s: [0.06, 0.7, 0.06] }),

                node("wrist", { t: [0, 0.7, 0], r: [0, 0, -30] }, [
                    leaf("wrist joint", "cylinder", METAL, { r: [90, 0, 0], s: [0.08, 0.1, 0.08] }),
                    leaf("palm", "cube", METAL, { t: [0, 0.05, 0], s: [0.5, 0.05, 0.12] }),
                    node("finger a", { t: [0.22, 0.075, 0] }, [
                        leaf("finger a box", "cube", ARM_COLOUR, { t: [0, 0.125, 0], s: [0.03, 0.25, 0.1] })
                    ]),
                    node("finger b", { t: [-0.22, 0.075, 0] }, [
                        leaf("finger b box", "cube", ARM_COLOUR, { t: [0, 0.125, 0], s: [0.03, 0.25, 0.1] })
                    ]),
                    node("tool", { t: [0, 0.2, 0] })
                ])
            ])
        ])
    ]);
}


function build_mast() {
    return node("mast", { t: [0.95, DECK, 0.45] }, [
        leaf("mast pole", "cylinder", METAL, { t: [0, 0.6, 0], s: [0.06, 1.2, 0.06] }),

        node("pan", { t: [0, 1.2, 0] }, [                      // vai rodar em Y
            leaf("pan joint", "cylinder", METAL, { t: [0, 0.03, 0], s: [0.1, 0.06, 0.1] }),

            node("tilt", { t: [0, 0.14, 0] }, [                 // vai rodar em Z
                leaf("tilt joint", "cylinder", METAL, { r: [90, 0, 0], s: [0.08, 0.12, 0.08] }),
                leaf("mast head", "cube", MAST_COLOUR, { t: [0.03, 0, 0], s: [0.18, 0.14, 0.34] }),
                leaf("lens a", "cylinder", METAL, { t: [0.13, 0, 0.08], r: [0, 0, 90], s: [0.07, 0.04, 0.07] }),
                leaf("lens b", "cylinder", METAL, { t: [0.13, 0, -0.08], r: [0, 0, 90], s: [0.07, 0.04, 0.07] }),
                // node("flashlight", { t: [0.15, 0, 0], r: [0, -90, 0] })
            ])
        ])
    ]);
}

function build_axle(id, x) {
    return node("axle " + id, { t: [x, 0, 0] }, [
        build_wheel(id + "l", 0, -0.85),   // esquerda
        build_wheel(id + "r", 0, 0.85),    // direita
    ]);
}

function build_wheel(id, x, z) {
    const face = Math.sign(z) * (WIDTH / 2 + 0.01);
    return node("steer " + id, { t: [x, RADIOUS, z] }, [
        node("wheel " + id, {}, [
            leaf("tyre " + id, "cylinder", [0.1, 0.1, 0.1, 1], { r: [90, 0, 0], s: [2 * RADIOUS, WIDTH, 2 * RADIOUS] }),
            leaf("spoke a " + id, "cube", [0.6, 0.6, 0.6, 1], { t: [0, 0, face], s: [1.8 * RADIOUS, 0.05, 0.02] }),
            leaf("spoke b " + id, "cube", [0.6, 0.6, 0.6, 1], { t: [0, 0, face], r: [0, 0, 90], s: [1.8 * RADIOUS, 0.05, 0.02] }),
        ])
    ]);
}

function build_box() {

    const out_x = BOX_X + 2 * BOX_WALL;
    const out_z = BOX_Z + 2 * BOX_WALL;
    const wx = (BOX_X + BOX_WALL) / 2;
    const wz = (BOX_Z + BOX_WALL) / 2;

    return node("box", { t: [0.4, DECK + BOX_WALL, -0.25] }, [
        leaf("box floor", "cube", BOX_COLOUR, { t: [0, -BOX_WALL / 2, 0], s: [out_x, BOX_WALL, out_z] }),
        leaf("box front", "cube", BOX_COLOUR, { t: [wx, BOX_H / 2, 0], s: [BOX_WALL, BOX_H, BOX_Z] }),
        leaf("box back", "cube", BOX_COLOUR, { t: [-wx, BOX_H / 2, 0], s: [BOX_WALL, BOX_H, BOX_Z] }),
        leaf("box left", "cube", BOX_COLOUR, { t: [0, BOX_H / 2, -wz], s: [out_x, BOX_H, BOX_WALL] }),
        leaf("box right", "cube", BOX_COLOUR, { t: [0, BOX_H / 2, wz], s: [out_x, BOX_H, BOX_WALL] }),
    ]);
}


function build_rover() {
    return node("rover", {}, [
        leaf("body", "cube", [0.85, 0.75, 0.62, 1], { t: [0, 0.8, 0], s: [2.5, 0.4, 1.4] }),
        build_axle("f", 1),     // frente
        build_axle("m", 0),     // meio
        build_axle("e", -1),    // trás
        build_mast(),
        build_box(),
        build_arm()
    ]);
}

// ---------------------------------------------------------------------------
// The scene. An example only, to show how a graph is built: a tile of
// ground and a small turret with an arm, which keys q and e turn. Replace it
// with the ground, the rocks and the rover.
// ---------------------------------------------------------------------------

function build_scene() {
    return node("root", {}, [
        build_ground(), ...build_rocks(), build_rover()
    ]);
}

// ---------------------------------------------------------------------------

function position_of(n) {
    const m = world(n);
    return [m[0][3], m[1][3], m[2][3]];
}

function grab_rock() {
    const tool = find(scene, "tool");
    const position = position_of(tool);

    let best = null, best_d = GRAB_DISTANCE;
    for (const c of scene.children) {
        if (!c.name.startsWith("rock")) continue;
        const t = c.transform.translation;
        const d = Math.hypot(t[0] - position[0], t[1] - position[1], t[2] - position[2]);
        if (d < best_d) { best = c; best_d = d; }
    }
    if (!best) return;

    reparent(best, tool);
    best.transform.translation = [0, 0, 0];
    held_rock = best;
}

function drop_rock() {
    if (!held_rock) return;
    const tool = find(scene, "tool");
    const box = find(scene, "box");
    const p = position_of(tool);
    const q = to_local(box, p);
    const half = held_rock.transform.scale[1] / 2;

    if (Math.abs(q[0]) < BOX_X / 2 && Math.abs(q[2]) < BOX_Z / 2 && q[1] > 0) {
        reparent(held_rock, box);
        held_rock.transform.translation = [q[0], half, q[2]];
        samples++;
        update_hud();
    } else {
        reparent(held_rock, scene);
        held_rock.transform.translation = [p[0], half, p[2]];   // no chão, por baixo da garra
    }
    held_rock = null;
}

// ---------------------------------------------------------------------------
// VIEWS
// ---------------------------------------------------------------------------

function eye_distance() {
    return zoom / Math.tan(FOVY / 2 * Math.PI / 180);
}

function viewport_of(v) {
    const W = canvas.width, H = canvas.height;
    if (!four_views) return [0, 0, W, H];

    const w = Math.floor(W / 2);
    const h = Math.floor(H / 2);
    if (v == 0) return [0, H - h, w, h];
    if (v == 1) return [w, H - h, W - w, h];
    if (v == 2) return [0, 0, w, H - h];
    return [w, 0, W - w, H - h];

}

function view_matrix(v) {
    const target = vec3(rover_state.x, 1, rover_state.z);
    const d = eye_distance();
    if (v == 0) return lookAt(vec3(target[0], 1, target[2] + d), target, vec3(0, 1, 0));       // frente
    if (v == 1) return lookAt(vec3(target[0] - d, 1, target[2]), target, vec3(0, 1, 0));       // esquerda
    if (v == 2) return lookAt(vec3(target[0], 1 + d, target[2]), target, vec3(0, 0, -1));      // topo
    const k = d / Math.sqrt(3);                                                                // quarta (diagonal)
    return lookAt(vec3(target[0] + k, 1 + k, target[2] + k), target, vec3(0, 1, 0));
}

function projection_matrix(aspect) {
    const far = eye_distance() + 100;
    if (perspective_on)
        return perspective(FOVY, aspect, 0.1, far);
    else
        return ortho(-aspect * zoom, aspect * zoom, -zoom, zoom, -100, far);
}


// ---------------------------------------------------------------------------
// Input. Keys that act while held (driving, steering, the joints) are kept in
// a set, and update() moves things by an amount proportional to the time
// that has passed, so that the speed does not depend on the frame rate or on
// the keyboard's repeat rate. Keys that act once go in on_key().
// ---------------------------------------------------------------------------

const held = new Set();

function on_key(key) {
    switch (key) {
        case '0':       // uma vista / quatro vistas
            four_views = !four_views;
            break;
        case '1':       // frente
            current_view = 0;
            four_views = false;
            break;
        case '2':       // esquerda
            current_view = 1;
            four_views = false;
            break;
        case '3':       // topo
            current_view = 2;
            four_views = false;
            break;
        case '4':       // quarta vista
            current_view = 3;
            four_views = false;
            break;
        case '7':
            break;
        case '9':
            perspective_on = !perspective_on;
            break;
        case 'r':
            break;
        case 'x':
            rover_state.steer = 0;
            break;
        case 'p':  // close and open fingers 
            const finger_a = find(scene, "finger a");
            const finger_b = find(scene, "finger b");
            if (!gripper_closed) {
                grab_rock();
                gripper_closed = true;
                if (held_rock) {
                    const s = held_rock.transform.scale;
                    const half = Math.max(s[0], s[2]) / 2 + 0.015;
                    finger_a.transform.translation[0] = half;
                    finger_b.transform.translation[0] = -half;
                } else {
                    finger_a.transform.translation[0] = 0.03;
                    finger_b.transform.translation[0] = -0.03;
                }
            } else {
                drop_rock();
                gripper_closed = false;
                finger_a.transform.translation[0] = 0.22;
                finger_b.transform.translation[0] = -0.22;
            }
            break;
        case ' ':       // wireframe / solid / both
            display_mode = (display_mode + 1) % 3;
            break;
        case 'c':       // mostrar / esconder os comandos
            help_visible = !help_visible;
            if (help_visible) help.style.display = "block";
            else help.style.display = "none";
            break;
    }
}

// dy > 0 when the wheel is scrolled down (towards the user)
function on_wheel(dy) {
    zoom = Math.max(1, Math.min(60, zoom * (1 + dy / 1000)));
}

// dt: seconds since the last frame
function update(dt) {
    const TIME = 45 * dt;


    const turret = find(scene, "turret");
    if (held.has('q')) turret.transform.rotation[1] = Math.min(TURRET_MAX, turret.transform.rotation[1] + TIME);
    if (held.has('e')) turret.transform.rotation[1] = Math.max(TURRET_MIN, turret.transform.rotation[1] - TIME);

    const shoulder = find(scene, "shoulder");
    if (held.has('u')) shoulder.transform.rotation[2] = Math.min(SHOULDER_MAX, shoulder.transform.rotation[2] + TIME);
    if (held.has('j')) shoulder.transform.rotation[2] = Math.max(SHOULDER_MIN, shoulder.transform.rotation[2] - TIME);

    const elbow = find(scene, "elbow");
    if (held.has('i')) elbow.transform.rotation[2] = Math.min(ELBOW_MAX, elbow.transform.rotation[2] + TIME);
    if (held.has('k')) elbow.transform.rotation[2] = Math.max(ELBOW_MIN, elbow.transform.rotation[2] - TIME);

    const wrist = find(scene, "wrist");
    if (held.has('o')) wrist.transform.rotation[2] = Math.min(WRIST_MAX, wrist.transform.rotation[2] + TIME);
    if (held.has('l')) wrist.transform.rotation[2] = Math.max(WRIST_MIN, wrist.transform.rotation[2] - TIME);

    const pan = find(scene, "pan");
    if (held.has('f')) pan.transform.rotation[1] = Math.min(PAN_MAX, pan.transform.rotation[1] + TIME);
    if (held.has('h')) pan.transform.rotation[1] = Math.max(PAN_MIN, pan.transform.rotation[1] - TIME);

    const tilt = find(scene, "tilt");
    if (held.has('t')) tilt.transform.rotation[2] = Math.min(TILT_MAX, tilt.transform.rotation[2] + TIME);
    if (held.has('g')) tilt.transform.rotation[2] = Math.max(TILT_MIN, tilt.transform.rotation[2] - TIME);

    if (held.has('a')) rover_state.steer = Math.min(MAX_STEER, rover_state.steer + STEER_SPEED * dt);
    if (held.has('d')) rover_state.steer = Math.max(-MAX_STEER, rover_state.steer - STEER_SPEED * dt);
    for (const side of ["l", "r"]) {
        find(scene, "steer f" + side).transform.rotation[1] = rover_state.steer;
        find(scene, "steer e" + side).transform.rotation[1] = -rover_state.steer;
    }

    let v = 0;
    if (held.has('w')) v += rover_state.speed;
    if (held.has('s')) v -= rover_state.speed;
    const dist = v * dt;

    const steer_rad = rover_state.steer * Math.PI / 180;
    rover_state.heading += (dist * Math.tan(steer_rad) / WHEELBASE) * 180 / Math.PI;

    const h = rover_state.heading * Math.PI / 180;
    rover_state.x += dist * Math.cos(h);
    rover_state.z -= dist * Math.sin(h);

    rover_state.roll -= (dist / RADIOUS) * 180 / Math.PI;

    const rover = find(scene, "rover");
    rover.transform.translation[0] = rover_state.x;
    rover.transform.translation[2] = rover_state.z;
    rover.transform.rotation[1] = rover_state.heading;

    for (const id of ["fl", "fr", "ml", "mr", "el", "er"])
        find(scene, "wheel " + id).transform.rotation[2] = rover_state.roll;


}
// ---------------------------------------------------------------------------
// COMANDS AND VIEWS LABLES
// ---------------------------------------------------------------------------

const VIEW_NAMES = ["Front", "Left", "Top"];
const labels = [];

function setup_labels() {
    for (let i = 0; i < 4; i++) {
        const div = document.createElement("div");
        div.style.cssText = "position:absolute; color:white; font:14px sans-serif;" +
            "background:rgba(0,0,0,0.5); padding:3px 8px; border-radius:4px;";
        document.body.appendChild(div);
        labels.push(div);
    }
}

function axis_factors() {
    const t = theta * Math.PI / 180;
    const g = gamma * Math.PI / 180;
    const fx = Math.sqrt(Math.cos(t) ** 2 + (Math.sin(t) * Math.sin(g)) ** 2);
    const fy = Math.abs(Math.cos(g));
    const fz = Math.sqrt(Math.sin(t) ** 2 + (Math.cos(t) * Math.sin(g)) ** 2);
    return [fx, fy, fz];
}

function axonometric_type(f) {
    const xy = Math.abs(f[0] - f[1]) < 0.01;
    const xz = Math.abs(f[0] - f[2]) < 0.01;
    const yz = Math.abs(f[1] - f[2]) < 0.01;
    if (xy && xz) return "isometric";
    if (xy || xz || yz) return "dimetric";
    return "trimetric";
}

function label_text(v) {
    let proj;
    if (perspective_on) proj = "perspective";
    else proj = "parallel";

    if (v < 3) return VIEW_NAMES[v] + " (" + proj + ")";

    const angles = "θ=" + theta.toFixed(1) + "° γ=" + gamma.toFixed(1) + "°";
    if (perspective_on) return "Perspective " + angles;

    const f = axis_factors();
    return "Axonometric – " + axonometric_type(f) + " " + angles +
        " (" + f[0].toFixed(2) + " : " + f[1].toFixed(2) + " : " + f[2].toFixed(2) + ")";
}

let help;
let help_visible = true;

function setup_help() {
    help = document.createElement("div");
    help.style.cssText = "position:absolute; bottom:10px; left:10px; color:white;" +
        "font:13px monospace; background:rgba(0,0,0,0.6); padding:8px 12px;" +
        "border-radius:4px; white-space:pre; line-height:1.4;";
    help.textContent =
        "w / s      drive forward / back\n" +
        "a / d      steer  (x: straighten)\n" +
        "q / e      arm turret\n" +
        "u / j      shoulder\n" +
        "i / k      elbow\n" +
        "o / l      wrist\n" +
        "p          close / open gripper\n" +
        "f / h      mast pan\n" +
        "t / g      mast tilt\n" +
        "0          one view / four views\n" +
        "1 2 3 4    front / left / top / fourth view\n" +
        "9          parallel / perspective\n" +
        "space      solid / wireframe / both\n" +
        "wheel      zoom\n" +
        "c          hide these commands\n" +
        "7          isometric / dimetric / trimetric\n" +
        "arrows     change θ and γ (fourth view)\n" +
        "r          reset zoom and angles\n";
    document.body.appendChild(help);
}

// ---------------------------------------------------------------------------

let hud;
function setup_hud() {
    hud = document.createElement("div");
    hud.style.cssText = "position:absolute; bottom:10px; right:10px; color:white;" +
        "font:16px sans-serif; background:rgba(0,0,0,0.5); padding:6px 10px; border-radius:4px;";
    document.body.appendChild(hud);
    update_hud();
}

function update_hud() {
    if (hud) hud.textContent = "Samples in box: " + samples;
}

function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
function key_of(event) {
    if (event.key.length == 1)
        return event.key.toLowerCase();
    else
        return event.key;
}

function setup_input() {
    window.addEventListener("keydown", (event) => {
        if (!event.repeat) on_key(key_of(event));
        held.add(key_of(event));
    });
    window.addEventListener("keyup", (event) => held.delete(key_of(event)));
    window.addEventListener("blur", () => held.clear());
    canvas.addEventListener("wheel", (event) => {
        on_wheel(event.deltaY);
        event.preventDefault();
    });
}

function setup(shaders) {
    canvas = document.getElementById("gl-canvas");
    gl = setupWebGL(canvas);

    program = buildProgramFromSources(gl, shaders["flat.vert"], shaders["flat.frag"]);

    CUBE.init(gl);
    SPHERE.init(gl);
    CYLINDER.init(gl);
    PYRAMID.init(gl);
    TORUS.init(gl);

    scene = build_scene();
    console.log("Primitives in the scene: " + count_primitives(scene));

    resize();
    window.addEventListener("resize", resize);
    setup_input();
    setup_hud();
    setup_labels();
    setup_help();

    gl.clearColor(0.55, 0.75, 0.95, 1.0);
    gl.enable(gl.DEPTH_TEST);

    window.requestAnimationFrame(animate);
}

function draw_primitive(primitive, mv) {
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_model_view"), false, flatten(mv));
    if (black_lines)
        gl.uniform4fv(gl.getUniformLocation(program, "u_color"), [0, 0, 0, 1]);
    else
        gl.uniform4fv(gl.getUniformLocation(program, "u_color"), primitive.colour);
    PRIMITIVES[primitive.geometry].draw(gl, program, primitive_mode);
}

function draw_scene(V, P) {
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "u_projection"), false, flatten(P));

    if (display_mode == 0 || display_mode == 2) {
        primitive_mode = gl.TRIANGLES;
        black_lines = false;
        if (display_mode == 2) {
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(1, 1);
        }
        STACK.loadMatrix(V);
        draw(scene, draw_primitive);
        gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    if (display_mode == 1 || display_mode == 2) {
        primitive_mode = gl.LINES;
        black_lines = (display_mode == 2);
        STACK.loadMatrix(V);
        draw(scene, draw_primitive);
    }
}

let last_time;

function animate(time) {
    window.requestAnimationFrame(animate);

    const dt = last_time === undefined ? 0 : (time - last_time) / 1000;
    last_time = time;
    update(dt);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let views;
    if (four_views) views = [0, 1, 2, 3];
    else views = [current_view];

    for (let i = 0; i < 4; i++) labels[i].style.display = "none";

    gl.useProgram(program);
    for (const v of views) {
        const vp = viewport_of(v);
        gl.viewport(vp[0], vp[1], vp[2], vp[3]);
        const aspect = vp[2] / vp[3];
        const P = projection_matrix(aspect);
        draw_scene(view_matrix(v), P);

        labels[v].style.display = "block";
        labels[v].style.left = (vp[0] + 10) + "px";
        labels[v].style.top = (canvas.height - vp[1] - vp[3] + 10) + "px";
        labels[v].textContent = label_text(v);
    }
    gl.useProgram(null);
}

loadShadersFromURLS(["flat.vert", "flat.frag"]).then(shaders => setup(shaders));
