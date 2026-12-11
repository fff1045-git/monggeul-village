# Blender: Meshy OBJ(+MTL+PNG) → GLB (텍스처를 꼭 담는다)
# 쓰는 법: blender --background --factory-startup --python tools/obj2glb.py -- <원본.obj> <결과.glb> <텍스처.png>
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:]
src, dst, png = [os.path.abspath(p) for p in argv[:3]]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)
img = bpy.data.images.load(png, check_existing=True)
img.pack()
for o in bpy.context.scene.objects:
    if o.type != 'MESH':
        continue
    if not any(o.data.materials):                       # .mtl 을 못 찾았으면 재질을 새로 만든다
        mat = bpy.data.materials.new('meshy_tex')
        mat.use_nodes = True
        o.data.materials.clear()
        o.data.materials.append(mat)
    for m in o.data.materials:
        if not m:
            continue
        m.use_nodes = True
        nt = m.node_tree
        tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None)
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if tex is None:
            tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = img
        if bsdf is not None:
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Metallic'].default_value = 0.0
            bsdf.inputs['Roughness'].default_value = 0.85
    print('mesh', o.name, 'verts', len(o.data.vertices), 'faces', len(o.data.polygons), 'image', img.size[:])
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_yup=True, export_apply=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='AUTO')
print('exported', dst, os.path.getsize(dst))
