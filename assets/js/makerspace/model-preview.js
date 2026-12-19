// In-browser STL / 3MF viewer for admin request previews.
// three.js is loaded on first use from esm.sh (it rewrites the loaders' bare
// "three" imports so every module shares one three instance), so pages that
// never open a preview pay nothing.
(function () {
  const THREE_VERSION = '0.160.0';
  const CDN = `https://esm.sh/three@${THREE_VERSION}`;
  let modulesPromise = null;

  function loadThreeModules() {
    if (!modulesPromise) {
      modulesPromise = Promise.all([
        import(CDN),
        import(`${CDN}/examples/jsm/controls/OrbitControls.js`),
        import(`${CDN}/examples/jsm/loaders/STLLoader.js`),
        import(`${CDN}/examples/jsm/loaders/3MFLoader.js`)
      ]).then(function (mods) {
        return {
          THREE: mods[0],
          OrbitControls: mods[1].OrbitControls,
          STLLoader: mods[2].STLLoader,
          ThreeMFLoader: mods[3].ThreeMFLoader
        };
      }).catch(function (error) {
        modulesPromise = null; // allow a retry after a network blip
        throw new Error('Could not load the 3D viewer (check your connection). ' + (error && error.message ? error.message : ''));
      });
    }
    return modulesPromise;
  }

  function buildObject(mods, arrayBuffer, fileName) {
    const { THREE } = mods;
    if (/\.3mf$/i.test(fileName)) {
      // 3MF carries its own materials/colors.
      return new mods.ThreeMFLoader().parse(arrayBuffer);
    }
    const geometry = new mods.STLLoader().parse(arrayBuffer);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: 0x1fa8c4, metalness: 0.05, roughness: 0.6 });
    return new THREE.Mesh(geometry, material);
  }

  // Slicers export Z-up; three.js is Y-up. Rotate so the model sits on its base.
  function placeOnGround(mods, object) {
    const { THREE } = mods;
    object.rotation.x = -Math.PI / 2;
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    object.position.x -= center.x;
    object.position.z -= center.z;
    object.position.y -= box.min.y;
    object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(object);
  }

  function describeSize(mods, box) {
    const size = box.getSize(new mods.THREE.Vector3());
    // STL/3MF units are millimetres by convention.
    return `${size.x.toFixed(1)} × ${size.z.toFixed(1)} × ${size.y.toFixed(1)} mm`;
  }

  // Renders the model into container. Resolves to { dispose, sizeLabel }.
  async function render(container, arrayBuffer, fileName) {
    const mods = await loadThreeModules();
    const { THREE } = mods;

    let object;
    try {
      object = buildObject(mods, arrayBuffer, fileName);
    } catch (error) {
      throw new Error('This file could not be read as an STL or 3MF model.');
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f8fb);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    scene.add(object);

    const box = placeOnGround(mods, object);
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) || 1;
    const grid = new THREE.GridHelper(radius * 2, 20, 0x9aabb8, 0xd6e0e8);
    scene.add(grid);

    const camera = new THREE.PerspectiveCamera(40, 1, radius / 100, radius * 100);
    const target = new THREE.Vector3(0, size.y / 2, 0);
    camera.position.set(radius * 1.4, radius * 1.1, radius * 1.6);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new mods.OrbitControls(camera, renderer.domElement);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.update();

    function resize() {
      const width = container.clientWidth || 600;
      const height = container.clientHeight || 400;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let frame = 0;
    function animate() {
      frame = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();

    function dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      scene.traverse(function (node) {
        if (node.geometry) node.geometry.dispose();
        if (node.material) {
          (Array.isArray(node.material) ? node.material : [node.material]).forEach(function (m) { m.dispose(); });
        }
      });
      renderer.dispose();
      container.innerHTML = '';
    }

    return { dispose, sizeLabel: describeSize(mods, box) };
  }

  window.MakerspaceModelPreview = { render };
})();
