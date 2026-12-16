import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import net.minecraft.SharedConstants;
import net.minecraft.client.model.geom.LayerDefinitions;
import net.minecraft.client.model.geom.ModelLayerLocation;
import net.minecraft.client.model.geom.ModelLayers;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.model.geom.builders.LayerDefinition;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.entity.EntityDimensions;
import net.minecraft.world.entity.EntityType;
import org.joml.Matrix4f;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

// Extracts vanilla entity cuboid geometry from the client's own LayerDefinitions.
// Run through tools/extract-entity-models.mjs; output is src/viewer/entity-models.js.
public class EntityModelExtractor {
  record LayerSpec(String layer, String texture) {}
  record Spec(String id, LayerSpec... layers) {}

  static Field childrenField;
  static Field cubesField;
  static Field polygonsField;
  static Field verticesField;
  static Field positionField;
  static Field uField;
  static Field vField;

  static Spec single(String id, String layer, String texture) {
    return new Spec(id, new LayerSpec(layer, texture));
  }

  public static void main(String[] args) throws Exception {
    SharedConstants.tryDetectVersion();
    Bootstrap.bootStrap();
    Map<ModelLayerLocation, LayerDefinition> roots = LayerDefinitions.createRoots();
    childrenField = ModelPart.class.getDeclaredField("children");
    childrenField.setAccessible(true);
    cubesField = ModelPart.class.getDeclaredField("cubes");
    cubesField.setAccessible(true);
    polygonsField = ModelPart.Cube.class.getDeclaredField("polygons");
    polygonsField.setAccessible(true);
    Class<?> polygonClass = Class.forName("net.minecraft.client.model.geom.ModelPart$Polygon");
    verticesField = polygonClass.getDeclaredField("vertices");
    verticesField.setAccessible(true);
    Class<?> vertexClass = Class.forName("net.minecraft.client.model.geom.ModelPart$Vertex");
    positionField = vertexClass.getDeclaredField("pos");
    positionField.setAccessible(true);
    uField = vertexClass.getDeclaredField("u");
    uField.setAccessible(true);
    vField = vertexClass.getDeclaredField("v");
    vField.setAccessible(true);

    List<Spec> specs = buildSpecs();
    JsonObject entities = new JsonObject();
    int totalFaces = 0;
    for (Spec spec : specs) {
      String[] parts = spec.id().split(":");
      EntityType<?> type = BuiltInRegistries.ENTITY_TYPE.get(ResourceLocation.fromNamespaceAndPath(parts[0], parts[1]));
      if (type == null) throw new IllegalStateException("Unknown entity type " + spec.id());
      EntityDimensions dimensions = type.getDimensions();
      JsonArray layers = new JsonArray();
      double[] bounds = {Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE, -Double.MAX_VALUE, -Double.MAX_VALUE, -Double.MAX_VALUE};
      int faceCount = 0;
      for (LayerSpec layerSpec : spec.layers()) {
        ModelLayerLocation location = (ModelLayerLocation) ModelLayers.class.getField(layerSpec.layer()).get(null);
        LayerDefinition definition = roots.get(location);
        if (definition == null) throw new IllegalStateException("Missing model layer " + layerSpec.layer() + " for " + spec.id());
        ModelPart root = definition.bakeRoot();
        List<double[]> faces = new ArrayList<>();
        collect(root, new Matrix4f(), faces, bounds);
        JsonArray faceArray = new JsonArray();
        for (double[] face : faces) {
          JsonArray polygon = new JsonArray();
          for (double value : face) polygon.add(round(value, 5));
          faceArray.add(polygon);
        }
        JsonObject layer = new JsonObject();
        layer.addProperty("texture", "minecraft:" + layerSpec.texture());
        layer.add("faces", faceArray);
        layers.add(layer);
        faceCount += faces.size();
      }
      JsonObject entity = new JsonObject();
      entity.addProperty("width", round(dimensions.width(), 3));
      entity.addProperty("height", round(dimensions.height(), 3));
      entity.add("layers", layers);
      JsonArray boundArray = new JsonArray();
      for (double value : bounds) boundArray.add(round(value, 4));
      entity.add("bounds", boundArray);
      entities.add(spec.id(), entity);
      totalFaces += faceCount;
    }
    JsonObject root = new JsonObject();
    root.add("entities", entities);
    Gson gson = new GsonBuilder().serializeSpecialFloatingPointValues().create();
    String json = gson.toJson(root);
    Path output = Path.of(args[0]);
    Files.createDirectories(output.toAbsolutePath().getParent());
    Files.writeString(output, "export const ENTITY_MODELS = " + json + ";\n");
    System.out.println("EntityModelExtractor: entities=" + specs.size() + " faces=" + totalFaces + " bytes=" + json.length());
  }

  static List<Spec> buildSpecs() {
    List<Spec> specs = new ArrayList<>();
    specs.add(single("minecraft:allay", "ALLAY", "textures/entity/allay/allay.png"));
    specs.add(single("minecraft:armor_stand", "ARMOR_STAND", "textures/entity/armorstand/wood.png"));
    specs.add(single("minecraft:blaze", "BLAZE", "textures/entity/blaze.png"));
    specs.add(new Spec("minecraft:bogged",
      new LayerSpec("BOGGED", "textures/entity/skeleton/bogged.png"),
      new LayerSpec("BOGGED_OUTER_LAYER", "textures/entity/skeleton/bogged_overlay.png")));
    specs.add(single("minecraft:breeze", "BREEZE", "textures/entity/breeze/breeze.png"));
    specs.add(single("minecraft:cave_spider", "CAVE_SPIDER", "textures/entity/spider/cave_spider.png"));
    specs.add(single("minecraft:creeper", "CREEPER", "textures/entity/creeper/creeper.png"));
    specs.add(new Spec("minecraft:drowned",
      new LayerSpec("DROWNED", "textures/entity/zombie/drowned.png"),
      new LayerSpec("DROWNED_OUTER_LAYER", "textures/entity/zombie/drowned_outer_layer.png")));
    specs.add(single("minecraft:elder_guardian", "ELDER_GUARDIAN", "textures/entity/guardian_elder.png"));
    specs.add(single("minecraft:ender_dragon", "ENDER_DRAGON", "textures/entity/enderdragon/dragon.png"));
    specs.add(single("minecraft:enderman", "ENDERMAN", "textures/entity/enderman/enderman.png"));
    specs.add(single("minecraft:evoker", "EVOKER", "textures/entity/illager/evoker.png"));
    specs.add(single("minecraft:ghast", "GHAST", "textures/entity/ghast/ghast.png"));
    specs.add(single("minecraft:guardian", "GUARDIAN", "textures/entity/guardian.png"));
    specs.add(single("minecraft:husk", "HUSK", "textures/entity/zombie/husk.png"));
    specs.add(single("minecraft:magma_cube", "MAGMA_CUBE", "textures/entity/slime/magmacube.png"));
    specs.add(single("minecraft:phantom", "PHANTOM", "textures/entity/phantom.png"));
    specs.add(single("minecraft:piglin_brute", "PIGLIN_BRUTE", "textures/entity/piglin/piglin_brute.png"));
    specs.add(single("minecraft:pillager", "PILLAGER", "textures/entity/illager/pillager.png"));
    specs.add(single("minecraft:ravager", "RAVAGER", "textures/entity/illager/ravager.png"));
    specs.add(single("minecraft:shulker", "SHULKER", "textures/entity/shulker/shulker.png"));
    specs.add(single("minecraft:skeleton", "SKELETON", "textures/entity/skeleton/skeleton.png"));
    specs.add(single("minecraft:slime", "SLIME", "textures/entity/slime/slime.png"));
    specs.add(single("minecraft:spider", "SPIDER", "textures/entity/spider/spider.png"));
    specs.add(new Spec("minecraft:stray",
      new LayerSpec("STRAY", "textures/entity/skeleton/stray.png"),
      new LayerSpec("STRAY_OUTER_LAYER", "textures/entity/skeleton/stray_overlay.png")));
    specs.add(new Spec("minecraft:trader_llama",
      new LayerSpec("TRADER_LLAMA", "textures/entity/llama/creamy.png"),
      new LayerSpec("LLAMA_DECOR", "textures/entity/llama/decor/trader_llama.png")));
    specs.add(single("minecraft:villager", "VILLAGER", "textures/entity/villager/villager.png"));
    specs.add(single("minecraft:vindicator", "VINDICATOR", "textures/entity/illager/vindicator.png"));
    specs.add(single("minecraft:wandering_trader", "WANDERING_TRADER", "textures/entity/wandering_trader.png"));
    specs.add(single("minecraft:warden", "WARDEN", "textures/entity/warden/warden.png"));
    specs.add(single("minecraft:witch", "WITCH", "textures/entity/witch.png"));
    specs.add(single("minecraft:wither", "WITHER", "textures/entity/wither/wither.png"));
    specs.add(single("minecraft:wither_skeleton", "WITHER_SKELETON", "textures/entity/skeleton/wither_skeleton.png"));
    specs.add(single("minecraft:zombie", "ZOMBIE", "textures/entity/zombie/zombie.png"));
    specs.add(single("minecraft:zombified_piglin", "ZOMBIFIED_PIGLIN", "textures/entity/piglin/zombified_piglin.png"));
    return specs;
  }

  static double round(double value, int digits) {
    double factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  static void collect(ModelPart part, Matrix4f parent, List<double[]> faces, double[] bounds) throws Exception {
    Matrix4f local = new Matrix4f(parent);
    local.translate(part.x, part.y, part.z);
    if (part.xRot != 0 || part.yRot != 0 || part.zRot != 0) {
      local.rotate(new Quaternionf().rotationZYX(part.zRot, part.yRot, part.xRot));
    }
    if (part.xScale != 1 || part.yScale != 1 || part.zScale != 1) {
      local.scale(part.xScale, part.yScale, part.zScale);
    }
    for (Object cube : (List<?>) cubesField.get(part)) {
      for (Object polygon : (Object[]) polygonsField.get(cube)) {
        Object[] vertices = (Object[]) verticesField.get(polygon);
        double[] face = new double[20];
        for (int index = 0; index < vertices.length && index < 4; index++) {
          Object vertex = vertices[index];
          Vector3f position = new Vector3f((Vector3f) positionField.get(vertex));
          local.transformPosition(position);
          // Model pixels use +Y down and face -Z; convert to block units with +Y up and +Z front.
          double x = position.x / 16.0;
          double y = -position.y / 16.0;
          double z = -position.z / 16.0;
          face[index * 5] = x;
          face[index * 5 + 1] = y;
          face[index * 5 + 2] = z;
          face[index * 5 + 3] = uField.getFloat(vertex);
          face[index * 5 + 4] = vField.getFloat(vertex);
          bounds[0] = Math.min(bounds[0], x);
          bounds[1] = Math.min(bounds[1], y);
          bounds[2] = Math.min(bounds[2], z);
          bounds[3] = Math.max(bounds[3], x);
          bounds[4] = Math.max(bounds[4], y);
          bounds[5] = Math.max(bounds[5], z);
        }
        faces.add(face);
      }
    }
    Map<String, ModelPart> children = (Map<String, ModelPart>) childrenField.get(part);
    for (ModelPart child : children.values()) collect(child, local, faces, bounds);
  }
}
