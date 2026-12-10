const canvas = document.createElement('canvas')
canvas.id = 'fluid'
document.body.prepend(canvas)
const gl = canvas.getContext('webgl', {preserveDrawingBuffer: true})
const program = gl?.createProgram()
const still = matchMedia('(prefers-reduced-motion: reduce)').matches
if (gl) {
	compile(gl.VERTEX_SHADER, `
		attribute vec2 point;
		void main() {
			gl_Position = vec4(point, 0, 1);
		}
	`)
	compile(gl.FRAGMENT_SHADER, `
		precision mediump float;
		uniform vec2 size;
		uniform float time;
		uniform vec3 ink;
		uniform vec3 bloom;
		uniform vec3 mist;
		float hash(vec2 point) {
			return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
		}
		float noise(vec2 point) {
			vec2 cell = floor(point);
			vec2 part = fract(point);
			part = part * part * (3. - 2. * part);
			return mix(mix(hash(cell), hash(cell + vec2(1, 0)), part.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.), part.x), part.y);
		}
		void main() {
			vec2 uv = gl_FragCoord.xy / size.y;
			float slow = time * .03;
			uv += (vec2(noise(uv * 1.5 + slow), noise(uv * 1.5 - slow + 7.)) - .5) * .5;
			vec3 color = ink;
			for (int index = 0; index < 5; index++) {
				float seed = float(index);
				vec2 center = vec2(size.x / size.y * (.5 + .5 * sin(slow * (1. + seed * .3) + seed * 2.4)), .5 + .55 * cos(slow * (.8 + seed * .2) + seed * 1.3));
				color += mix(bloom, mist, mod(seed, 2.)) * exp(-pow(distance(uv, center) * 2.6, 2.)) * .2;
			}
			gl_FragColor = vec4(color, 1);
		}
	`)
	gl.linkProgram(program)
	gl.useProgram(program)
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
	gl.enableVertexAttribArray(0)
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
	requestAnimationFrame(draw)
}
if (gl && still) new MutationObserver(() => draw(0)).observe(document.documentElement, {attributes: true})

function compile(type, source) {
	const shader = gl.createShader(type)
	gl.shaderSource(shader, source)
	gl.compileShader(shader)
	gl.attachShader(program, shader)
}

function draw(now) {
	canvas.width = Math.ceil(innerWidth / 4)
	canvas.height = Math.ceil(innerHeight / 4)
	gl.viewport(0, 0, canvas.width, canvas.height)
	const style = getComputedStyle(document.documentElement)
	gl.uniform2f(gl.getUniformLocation(program, 'size'), canvas.width, canvas.height)
	gl.uniform1f(gl.getUniformLocation(program, 'time'), still ? 40 : now / 1000)
	for (const name of ['ink', 'bloom', 'mist']) gl.uniform3fv(gl.getUniformLocation(program, name), rgb(style.getPropertyValue('--' + name)))
	gl.drawArrays(gl.TRIANGLES, 0, 3)
	if (!still) requestAnimationFrame(draw)
}

function rgb(hex) {
	return hex.trim().match(/\w\w/g).map(pair => parseInt(pair, 16) / 255)
}
