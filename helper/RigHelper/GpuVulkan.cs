// What a graphics card's driver offers through Vulkan: GPU-Z's Vulkan page. Asked in a worker process (GpuApis.cs).
//
// Structs, numbers and names are Khronos' own (vulkan_core.h, Vulkan-Headers, Apache-2.0 or MIT). Limits and features keep
// the names Vulkan gives them, which is what anyone looking them up searches for.

using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace Rig.Helper;

static unsafe class GpuVulkan
{
    /// VkPhysicalDeviceLimits in order: u and i whole numbers, q 64-bit, f fractions, b yes or no, s sample counts; a digit for more than one.
    const string Limits = """
        maxImageDimension1D:u maxImageDimension2D:u maxImageDimension3D:u maxImageDimensionCube:u maxImageArrayLayers:u maxTexelBufferElements:u
        maxUniformBufferRange:u maxStorageBufferRange:u maxPushConstantsSize:u maxMemoryAllocationCount:u maxSamplerAllocationCount:u bufferImageGranularity:q
        sparseAddressSpaceSize:q maxBoundDescriptorSets:u maxPerStageDescriptorSamplers:u maxPerStageDescriptorUniformBuffers:u
        maxPerStageDescriptorStorageBuffers:u maxPerStageDescriptorSampledImages:u maxPerStageDescriptorStorageImages:u
        maxPerStageDescriptorInputAttachments:u maxPerStageResources:u maxDescriptorSetSamplers:u maxDescriptorSetUniformBuffers:u
        maxDescriptorSetUniformBuffersDynamic:u maxDescriptorSetStorageBuffers:u maxDescriptorSetStorageBuffersDynamic:u maxDescriptorSetSampledImages:u
        maxDescriptorSetStorageImages:u maxDescriptorSetInputAttachments:u maxVertexInputAttributes:u maxVertexInputBindings:u maxVertexInputAttributeOffset:u
        maxVertexInputBindingStride:u maxVertexOutputComponents:u maxTessellationGenerationLevel:u maxTessellationPatchSize:u
        maxTessellationControlPerVertexInputComponents:u maxTessellationControlPerVertexOutputComponents:u maxTessellationControlPerPatchOutputComponents:u
        maxTessellationControlTotalOutputComponents:u maxTessellationEvaluationInputComponents:u maxTessellationEvaluationOutputComponents:u
        maxGeometryShaderInvocations:u maxGeometryInputComponents:u maxGeometryOutputComponents:u maxGeometryOutputVertices:u
        maxGeometryTotalOutputComponents:u maxFragmentInputComponents:u maxFragmentOutputAttachments:u maxFragmentDualSrcAttachments:u
        maxFragmentCombinedOutputResources:u maxComputeSharedMemorySize:u maxComputeWorkGroupCount:u3 maxComputeWorkGroupInvocations:u
        maxComputeWorkGroupSize:u3 subPixelPrecisionBits:u subTexelPrecisionBits:u mipmapPrecisionBits:u maxDrawIndexedIndexValue:u maxDrawIndirectCount:u
        maxSamplerLodBias:f maxSamplerAnisotropy:f maxViewports:u maxViewportDimensions:u2 viewportBoundsRange:f2 viewportSubPixelBits:u
        minMemoryMapAlignment:q minTexelBufferOffsetAlignment:q minUniformBufferOffsetAlignment:q minStorageBufferOffsetAlignment:q minTexelOffset:i
        maxTexelOffset:u minTexelGatherOffset:i maxTexelGatherOffset:u minInterpolationOffset:f maxInterpolationOffset:f subPixelInterpolationOffsetBits:u
        maxFramebufferWidth:u maxFramebufferHeight:u maxFramebufferLayers:u framebufferColorSampleCounts:s framebufferDepthSampleCounts:s
        framebufferStencilSampleCounts:s framebufferNoAttachmentsSampleCounts:s maxColorAttachments:u sampledImageColorSampleCounts:s
        sampledImageIntegerSampleCounts:s sampledImageDepthSampleCounts:s sampledImageStencilSampleCounts:s storageImageSampleCounts:s maxSampleMaskWords:u
        timestampComputeAndGraphics:b timestampPeriod:f maxClipDistances:u maxCullDistances:u maxCombinedClipAndCullDistances:u discreteQueuePriorities:u
        pointSizeRange:f2 lineWidthRange:f2 pointSizeGranularity:f lineWidthGranularity:f strictLines:b standardSampleLocations:b
        optimalBufferCopyOffsetAlignment:q optimalBufferCopyRowPitchAlignment:q nonCoherentAtomSize:q
        """;
    /// VkPhysicalDeviceFeatures and VkPhysicalDeviceVulkan11Features to 14Features, in order: every one is a yes or no.
    static readonly (uint Since, int Type, string Names)[] Features =
    [
        (0, 0, """
            robustBufferAccess fullDrawIndexUint32 imageCubeArray independentBlend geometryShader tessellationShader sampleRateShading dualSrcBlend logicOp
            multiDrawIndirect drawIndirectFirstInstance depthClamp depthBiasClamp fillModeNonSolid depthBounds wideLines largePoints alphaToOne multiViewport
            samplerAnisotropy textureCompressionETC2 textureCompressionASTC_LDR textureCompressionBC occlusionQueryPrecise pipelineStatisticsQuery
            vertexPipelineStoresAndAtomics fragmentStoresAndAtomics shaderTessellationAndGeometryPointSize shaderImageGatherExtended
            shaderStorageImageExtendedFormats shaderStorageImageMultisample shaderStorageImageReadWithoutFormat shaderStorageImageWriteWithoutFormat
            shaderUniformBufferArrayDynamicIndexing shaderSampledImageArrayDynamicIndexing shaderStorageBufferArrayDynamicIndexing
            shaderStorageImageArrayDynamicIndexing shaderClipDistance shaderCullDistance shaderFloat64 shaderInt64 shaderInt16 shaderResourceResidency
            shaderResourceMinLod sparseBinding sparseResidencyBuffer sparseResidencyImage2D sparseResidencyImage3D sparseResidency2Samples sparseResidency4Samples
            sparseResidency8Samples sparseResidency16Samples sparseResidencyAliased variableMultisampleRate inheritedQueries
            """),
        (2, 49, """
            storageBuffer16BitAccess uniformAndStorageBuffer16BitAccess storagePushConstant16 storageInputOutput16 multiview multiviewGeometryShader
            multiviewTessellationShader variablePointersStorageBuffer variablePointers protectedMemory samplerYcbcrConversion shaderDrawParameters
            """),
        (2, 51, """
            samplerMirrorClampToEdge drawIndirectCount storageBuffer8BitAccess uniformAndStorageBuffer8BitAccess storagePushConstant8 shaderBufferInt64Atomics
            shaderSharedInt64Atomics shaderFloat16 shaderInt8 descriptorIndexing shaderInputAttachmentArrayDynamicIndexing
            shaderUniformTexelBufferArrayDynamicIndexing shaderStorageTexelBufferArrayDynamicIndexing shaderUniformBufferArrayNonUniformIndexing
            shaderSampledImageArrayNonUniformIndexing shaderStorageBufferArrayNonUniformIndexing shaderStorageImageArrayNonUniformIndexing
            shaderInputAttachmentArrayNonUniformIndexing shaderUniformTexelBufferArrayNonUniformIndexing shaderStorageTexelBufferArrayNonUniformIndexing
            descriptorBindingUniformBufferUpdateAfterBind descriptorBindingSampledImageUpdateAfterBind descriptorBindingStorageImageUpdateAfterBind
            descriptorBindingStorageBufferUpdateAfterBind descriptorBindingUniformTexelBufferUpdateAfterBind descriptorBindingStorageTexelBufferUpdateAfterBind
            descriptorBindingUpdateUnusedWhilePending descriptorBindingPartiallyBound descriptorBindingVariableDescriptorCount runtimeDescriptorArray
            samplerFilterMinmax scalarBlockLayout imagelessFramebuffer uniformBufferStandardLayout shaderSubgroupExtendedTypes separateDepthStencilLayouts
            hostQueryReset timelineSemaphore bufferDeviceAddress bufferDeviceAddressCaptureReplay bufferDeviceAddressMultiDevice vulkanMemoryModel
            vulkanMemoryModelDeviceScope vulkanMemoryModelAvailabilityVisibilityChains shaderOutputViewportIndex shaderOutputLayer subgroupBroadcastDynamicId
            """),
        (3, 53, """
            robustImageAccess inlineUniformBlock descriptorBindingInlineUniformBlockUpdateAfterBind pipelineCreationCacheControl privateData
            shaderDemoteToHelperInvocation shaderTerminateInvocation subgroupSizeControl computeFullSubgroups synchronization2 textureCompressionASTC_HDR
            shaderZeroInitializeWorkgroupMemory dynamicRendering shaderIntegerDotProduct maintenance4
            """),
        (4, 55, """
            globalPriorityQuery shaderSubgroupRotate shaderSubgroupRotateClustered shaderFloatControls2 shaderExpectAssume rectangularLines bresenhamLines
            smoothLines stippledRectangularLines stippledBresenhamLines stippledSmoothLines vertexAttributeInstanceRateDivisor
            vertexAttributeInstanceRateZeroDivisor indexTypeUint8 dynamicRenderingLocalRead maintenance5 maintenance6 pipelineProtectedAccess pipelineRobustness
            hostImageCopy pushDescriptor
            """),
    ];

    static string[] Words(string names) => names.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);

    // ----- Asking -----

    public static void Read(ApiOut say, bool warp)
    {
        var lib = GpuApis.Library("vulkan-1.dll");
        if (lib == IntPtr.Zero) { say.None(No.Driver, "Vulkan isn't on this PC. The card maker's driver brings it"); return; }
        var find = (delegate* unmanaged<IntPtr, byte*, IntPtr>)GpuApis.Export(lib, "vkGetInstanceProcAddr");
        if (find == null) { say.None(No.Driver, "This PC's Vulkan is broken. Installing the card maker's driver again puts it right"); return; }
        void* Fn(IntPtr instance, string name) { fixed (byte* n = Encoding.ASCII.GetBytes(name + "\0")) return (void*)find(instance, n); }

        uint api = 1u << 22;
        var version = (delegate* unmanaged<uint*, int>)Fn(IntPtr.Zero, "vkEnumerateInstanceVersion");
        if (version != null) version(&api);
        var extensions = Listed(p => ((delegate* unmanaged<byte*, uint*, byte*, int>)Fn(IntPtr.Zero, "vkEnumerateInstanceExtensionProperties"))(null, p.Count, p.To), 260);
        var layers = Listed(p => ((delegate* unmanaged<uint*, byte*, int>)Fn(IntPtr.Zero, "vkEnumerateInstanceLayerProperties"))(p.Count, p.To), 520);

        // Overlays and recorders add themselves to every Vulkan program. None is needed here, and theirs is one more thing to crash.
        Environment.SetEnvironmentVariable("VK_LOADER_LAYERS_DISABLE", "~all~");
        IntPtr instance = IntPtr.Zero;
        // VkApplicationInfo and VkInstanceCreateInfo; the Vulkan version asked for is this PC's own.
        var app = stackalloc ulong[6];
        var info = stackalloc ulong[8];
        new Span<ulong>(app, 6).Clear();
        new Span<ulong>(info, 8).Clear();
        *((uint*)app + 11) = api;
        info[0] = 1;
        info[3] = (ulong)app;
        int made = ((delegate* unmanaged<ulong*, void*, IntPtr*, int>)Fn(IntPtr.Zero, "vkCreateInstance"))(info, null, &instance);
        if (made < 0 || instance == IntPtr.Zero) { say.None(made == -9 ? No.Driver : No.Failed, made == -9 ? "No graphics driver on this PC has Vulkan" : $"Vulkan didn't start (error {made})"); return; }

        uint count = 0;
        var cards = (delegate* unmanaged<IntPtr, uint*, IntPtr*, int>)Fn(instance, "vkEnumeratePhysicalDevices");
        cards(instance, &count, null);
        count = Math.Min(count, 16);
        var list = new IntPtr[16];
        fixed (IntPtr* p = list) if (count == 0 || cards(instance, &count, p) < 0) { say.None(No.Driver, "No graphics driver on this PC has Vulkan"); return; }

        var properties = (delegate* unmanaged<IntPtr, byte*, void>)Fn(instance, "vkGetPhysicalDeviceProperties");
        var properties2 = (delegate* unmanaged<IntPtr, byte*, void>)Fn(instance, "vkGetPhysicalDeviceProperties2");
        var features = (delegate* unmanaged<IntPtr, byte*, void>)Fn(instance, "vkGetPhysicalDeviceFeatures");
        var features2 = (delegate* unmanaged<IntPtr, byte*, void>)Fn(instance, "vkGetPhysicalDeviceFeatures2");
        var memory = (delegate* unmanaged<IntPtr, byte*, void>)Fn(instance, "vkGetPhysicalDeviceMemoryProperties");
        var queues = (delegate* unmanaged<IntPtr, uint*, byte*, void>)Fn(instance, "vkGetPhysicalDeviceQueueFamilyProperties");
        var own = (delegate* unmanaged<IntPtr, byte*, uint*, byte*, int>)Fn(instance, "vkEnumerateDeviceExtensionProperties");
        byte[] Props(IntPtr card) { var b = new byte[824]; fixed (byte* p = b) properties(card, p); return b; }
        // Microsoft's Vulkan over DirectX lists the same cards again, so the makers' own go first and win.
        foreach (var (card, props) in list.Take((int)count).Select(c => (c, Props(c))).OrderBy(x => Basics(x.Item2).Name.StartsWith("Microsoft Direct3D12", StringComparison.Ordinal)))
        {
            var s = new FactSheet("gpu", "", "");
            var basics = Basics(props);
            // A processor pretending to be a graphics card (type 4), as a software Vulkan does.
            if ((basics.Type == 4) != warp) continue;
            uint both = Math.Min(basics.Api, api);
            bool core(uint minor) => (both >> 22) > 1 || (both >> 12 & 0x3FF) >= minor;
            var has = Listed(p => own(card, null, p.Count, p.To), 260);

            // What came later than Vulkan 1.0 is asked through a chain of structs, only the ones this card knows.
            string? driver = null;
            PciSpot? at = null;
            byte[] group = [];
            if (properties2 != null && core(1))
            {
                bool named = core(2) || has.Contains("VK_KHR_driver_properties"), placed = has.Contains("VK_EXT_pci_bus_info");
                byte[] d = new byte[536], b = new byte[32], g = new byte[32], head = new byte[840];
                fixed (byte* pd = d, pb = b, pg = g, ph = head)
                {
                    void* next = null;
                    void Link(byte* it, int type) { *(int*)it = type; *(void**)(it + 8) = next; next = it; }
                    if (named) Link(pd, 1000196000);
                    if (placed) Link(pb, 1000212000);
                    Link(pg, 1000094000);
                    Link(ph, 1000059001);
                    properties2(card, ph);
                }
                if (named) driver = Named(d, s);
                if (placed && BitConverter.ToUInt32(b, 20) is < 0x10000 and var bus) at = new PciSpot(bus, BitConverter.ToUInt32(b, 24), BitConverter.ToUInt32(b, 28));
                group = g;
            }
            Fill(s, basics, props, driver, group, has, extensions, layers);

            var kinds = new List<(uint Since, byte[] Yes)>();
            var first = new byte[220];
            fixed (byte* p = first) features(card, p);
            kinds.Add((0, first));
            if (features2 != null)
                foreach (var (since, type, names) in Features.Skip(1).Where(f => core(f.Since)))
                {
                    byte[] one = new byte[16 + 4 * Words(names).Length + 4], head = new byte[240];
                    fixed (byte* po = one, ph = head)
                    {
                        *(int*)po = type;
                        *(int*)ph = 1000059000;
                        *(void**)(ph + 8) = po;
                        features2(card, ph);
                    }
                    kinds.Add(((uint)type, one[16..]));
                }
            s.Table("gpu.vk.features", ["Feature", "Support"], FeatureRows(kinds));

            var m = new byte[520];
            fixed (byte* p = m) memory(card, p);
            Memory(s, m);
            uint n = 0;
            queues(card, &n, null);
            n = Math.Min(n, 32);
            var q = new byte[24 * 32];
            fixed (byte* p = q) queues(card, &n, p);
            Queues(s, q, (int)Math.Min(n, 32));
            say.Card(new ApiCard(basics.Name, basics.Vendor, basics.Device, at), s);
        }
    }

    readonly struct Into(uint* count, byte* to) { public readonly uint* Count = count; public readonly byte* To = to; }
    /// The names in one of Vulkan's lists, whose entries start with a name of up to 256 letters.
    static List<string> Listed(Func<Into, int> ask, int size)
    {
        uint n = 0;
        if (ask(new Into(&n, null)) < 0 || n == 0) return [];
        n = Math.Min(n, 1000);
        var all = new byte[n * size];
        fixed (byte* p = all) if (ask(new Into(&n, p)) < 0) return [];
        return Enumerable.Range(0, (int)n).Select(i => Text(all.AsSpan(i * size, 256))).Where(s => s.Length > 0).Order(StringComparer.Ordinal).ToList();
    }
    static string Text(ReadOnlySpan<byte> b) => Encoding.UTF8.GetString(b[..(b.IndexOf((byte)0) is >= 0 and var end ? end : b.Length)]).Trim();

    // ----- What the answers mean -----

    public sealed record Card(string Name, uint Api, uint Driver, uint Vendor, uint Device, uint Type);

    /// The start of VkPhysicalDeviceProperties; the limits follow at 296.
    public static Card Basics(byte[] p)
    {
        uint At(int i) => BitConverter.ToUInt32(p, i);
        return new Card(Text(p.AsSpan(20, 256)), At(0), At(4), At(8), At(12), At(16));
    }

    static string Version(uint v, bool patch) => $"{v >> 22 & 0x7F}.{v >> 12 & 0x3FF}" + (patch ? $".{v & 0xFFF}" : "");

    /// VkPhysicalDeviceDriverProperties: the driver's name at 20, its version in words at 276, the conformance tests it passed at 532.
    static string? Named(byte[] d, FactSheet s)
    {
        if (d[532] > 0) s.Put("gpu.vk.conformance", $"{d[532]}.{d[533]}.{d[534]}.{d[535]}"); else s.Why("gpu.vk.conformance", No.Unsupported, "The driver names no conformance version");
        string name = $"{Text(d.AsSpan(20, 256))} {Text(d.AsSpan(276, 256))}".Trim();
        return name.Length > 0 ? name : null;
    }

    static void Fill(FactSheet s, Card c, byte[] props, string? driver, byte[] group, List<string> has, List<string> instance, List<string> layers)
    {
        s.Put("gpu.api.vulkan", Version(c.Api, patch: false));
        s.Put("gpu.vk.version", Version(c.Api, patch: true));
        // Without its words, the driver's number, which each maker packs its own way (NVIDIA's is 10, 8, 8 and 6 bits).
        s.Put("gpu.vk.driver", driver ?? (c.Vendor == DisplayCard.Nvidia ? $"{c.Driver >> 22}.{c.Driver >> 14 & 0xFF:00}" : Version(c.Driver, patch: true)));
        s.Why("gpu.vk.conformance", No.Unsupported, "Asked for from Vulkan 1.2 on");
        s.Put("gpu.vk.type", c.Type switch { 1 => "Built into the processor", 2 => "Its own card or chip", 3 => "Virtual", 4 => "Software", _ => "Other" });
        void Some(string id, string no, params (string Ext, string Name)[] of)
        {
            var got = of.Where(x => has.Contains(x.Ext)).Select(x => x.Name).ToList();
            if (got.Count > 0) s.Put(id, string.Join(", ", got)); else s.Why(id, No.Unsupported, no);
        }
        Some("gpu.vk.raytracing", "Not supported", ("VK_KHR_ray_tracing_pipeline", "Ray tracing pipelines"), ("VK_KHR_ray_query", "Ray queries"), ("VK_EXT_ray_tracing_invocation_reorder", "Shader reordering"), ("VK_NV_ray_tracing", "NVIDIA's first version"));
        Some("gpu.vk.mesh", "Not supported", ("VK_EXT_mesh_shader", "Yes"), ("VK_NV_mesh_shader", "NVIDIA's own version"));
        Some("gpu.vk.video", "Not supported", ("VK_KHR_video_decode_h264", "H.264 decode"), ("VK_KHR_video_decode_h265", "HEVC decode"), ("VK_KHR_video_decode_av1", "AV1 decode"), ("VK_KHR_video_decode_vp9", "VP9 decode"),
            ("VK_KHR_video_encode_h264", "H.264 encode"), ("VK_KHR_video_encode_h265", "HEVC encode"), ("VK_KHR_video_encode_av1", "AV1 encode"));
        // VkPhysicalDeviceSubgroupProperties: the size at 16 and what it can do at 24.
        if (group.Length == 32 && BitConverter.ToUInt32(group, 16) is > 0 and <= 128 and var size)
        {
            uint can = BitConverter.ToUInt32(group, 24);
            string[] names = ["basic", "vote", "arithmetic", "ballot", "shuffle", "relative shuffle", "clustered", "quad", "partitioned", "rotate", "clustered rotate"];
            s.Put("gpu.vk.subgroup", $"{size} lanes: {string.Join(", ", names.Where((_, i) => (can >> i & 1) != 0))}");
        }
        else s.Why("gpu.vk.subgroup", No.Unsupported, "Asked for from Vulkan 1.1 on");
        s.Table("gpu.vk.limits", ["Limit", "Value"], LimitRows(props.AsSpan(296, 504)));
        s.Put("gpu.vk.extensions", has);
        s.Put("gpu.vk.instance", instance);
        if (layers.Count > 0) s.Put("gpu.vk.layers", layers); else s.Why("gpu.vk.layers", No.Unsupported, "None installed");
    }

    static List<object?[]> LimitRows(ReadOnlySpan<byte> b)
    {
        static string Whole(ulong v) => v.ToString("N0", CultureInfo.InvariantCulture);
        var rows = new List<object?[]>();
        int at = 0;
        foreach (string word in Words(Limits))
        {
            int colon = word.IndexOf(':');
            char kind = word[colon + 1];
            int many = word.Length > colon + 2 ? word[colon + 2] - '0' : 1, size = kind == 'q' ? 8 : 4;
            at = (at + size - 1) / size * size;
            var values = new List<string>();
            for (int i = 0; i < many; i++, at += size)
            {
                var v = b[at..];
                uint u = BitConverter.ToUInt32(v);
                values.Add(kind switch
                {
                    'q' => BitConverter.ToUInt64(v) is ulong q && q == ulong.MaxValue ? "No limit" : Whole(BitConverter.ToUInt64(v)),
                    'i' => BitConverter.ToInt32(v).ToString(CultureInfo.InvariantCulture),
                    'f' => BitConverter.ToSingle(v).ToString("0.######", CultureInfo.InvariantCulture),
                    'b' => u != 0 ? "Yes" : "No",
                    's' => u == 0 ? "None" : string.Join(", ", Enumerable.Range(0, 7).Where(n => (u >> n & 1) != 0).Select(n => $"{1 << n}x")),
                    _ => u == uint.MaxValue ? "No limit" : Whole(u),
                });
            }
            rows.Add([word[..colon], string.Join(kind == 'f' ? " to " : " × ", values)]);
        }
        return rows;
    }

    /// Each list of features by the Vulkan struct it's from: the numbers are yes or no, one after another.
    static List<object?[]> FeatureRows(List<(uint Type, byte[] Yes)> kinds)
    {
        var rows = new List<object?[]>();
        foreach (var (type, yes) in kinds)
        {
            var names = Words(Features.First(f => f.Type == type).Names);
            for (int i = 0; i < names.Length && i * 4 + 4 <= yes.Length; i++) rows.Add([names[i], BitConverter.ToUInt32(yes, i * 4) != 0 ? "Yes" : "No"]);
        }
        return rows;
    }

    static string Flags(uint v, string none, params string[] names) => names.Where((n, i) => n.Length > 0 && (v >> i & 1) != 0).ToList() is { Count: > 0 } got ? string.Join(", ", got) : none;

    /// VkPhysicalDeviceMemoryProperties: up to 32 kinds of 8 bytes after their count, then up to 16 heaps of 16 bytes from 264 after theirs.
    static void Memory(FactSheet s, byte[] m)
    {
        uint At(int i) => BitConverter.ToUInt32(m, i);
        var heaps = new List<object?[]>();
        for (int i = 0; i < Math.Min(At(260), 16u); i++)
            heaps.Add([$"Heap {i}", $"{(BitConverter.ToUInt64(m, 264 + i * 16) / 1048576.0).ToString("N0", CultureInfo.InvariantCulture)} MB", (At(264 + i * 16 + 8) & 1) != 0 ? "The card's own" : "Shared with the PC"]);
        if (heaps.Count > 0) s.Table("gpu.vk.heaps", ["Heap", "Size", "Memory"], heaps); else s.Why("gpu.vk.heaps", No.Failed);
        var kinds = new List<object?[]>();
        for (int i = 0; i < Math.Min(At(0), 32u); i++)
            kinds.Add([$"Type {i}", $"Heap {At(4 + i * 8 + 4)}", Flags(At(4 + i * 8), "No special kind", "Device local", "Host visible", "Host coherent", "Host cached", "Lazily allocated", "Protected", "Device coherent", "Device uncached", "RDMA capable")]);
        if (kinds.Count > 0) s.Table("gpu.vk.types", ["Type", "Heap", "Properties"], kinds); else s.Why("gpu.vk.types", No.Failed);
    }

    /// VkQueueFamilyProperties, 24 bytes each: what the family can do, then how many queues.
    static void Queues(FactSheet s, byte[] q, int count)
    {
        var rows = Enumerable.Range(0, count).Select(i => new object?[] { $"Family {i}", (double)BitConverter.ToUInt32(q, i * 24 + 4),
            Flags(BitConverter.ToUInt32(q, i * 24), "Nothing named", "Graphics", "Compute", "Transfer", "Sparse binding", "Protected", "Video decode", "Video encode", "", "Optical flow") }).ToList();
        if (rows.Count > 0) s.Table("gpu.vk.queues", ["Queues", "How many", "What they do"], rows); else s.Why("gpu.vk.queues", No.Failed);
    }

    // ----- Self-test -----

    public static IEnumerable<string> SelfChecks()
    {
        var p = new byte[824];
        void Put(int at, uint v) => BitConverter.TryWriteBytes(p.AsSpan(at), v);
        // Vulkan 1.4.312 by NVIDIA 621.47, on an RTX 3070. The limits' places are the ones a C compiler gives the struct.
        Put(0, 1u << 22 | 4u << 12 | 312); Put(4, 621u << 22 | 47u << 14); Put(8, 0x10DE); Put(12, 0x2484); Put(16, 2);
        Encoding.ASCII.GetBytes("NVIDIA GeForce RTX 3070").CopyTo(p, 20);
        Put(296 + 4, 32768); Put(296 + 32, 256); Put(296 + 48, 1024); Put(296 + 304, 64); Put(296 + 376, 0xF); Put(296 + 480, 1); Put(296 + 496, 64);
        BitConverter.TryWriteBytes(p.AsSpan(296 + 424), 1f);
        var s = new FactSheet("gpu", "", "");
        Fill(s, Basics(p), p, null, [], ["VK_KHR_ray_query", "VK_KHR_ray_tracing_pipeline"], [], []);
        string Got(string f) => s.Facts.TryGetValue(f, out var v) ? v.ToString() : "nothing";
        foreach (var (f, want) in new[] { ("gpu.api.vulkan", "1.4"), ("gpu.vk.version", "1.4.312"), ("gpu.vk.driver", "621.47"), ("gpu.vk.raytracing", "Ray tracing pipelines, Ray queries") })
            if (Got(f) != want) yield return $"Vulkan: {f} read as {Got(f)}, not {want}";
        var limits = LimitRows(p.AsSpan(296, 504)).ToDictionary(r => (string)r[0]!, r => (string)r[1]!);
        foreach (var (name, want) in new[] { ("maxImageDimension2D", "32,768"), ("maxPushConstantsSize", "256"), ("bufferImageGranularity", "1,024"), ("minMemoryMapAlignment", "64"), ("framebufferColorSampleCounts", "1x, 2x, 4x, 8x"), ("timestampPeriod", "1"), ("optimalBufferCopyOffsetAlignment", "1"), ("nonCoherentAtomSize", "64") })
            if (limits.GetValueOrDefault(name) != want) yield return $"Vulkan's {name} read as {limits.GetValueOrDefault(name)}, not {want}";
        var yes = new byte[220];
        yes[54 * 4] = 1;
        var rows = FeatureRows([(0, yes), (55, new byte[88])]);
        if (rows.Count != 55 + 21 || (string)rows[54][0]! != "inheritedQueries" || (string)rows[54][1]! != "Yes") yield return "Vulkan's features read wrong";
        var m = new byte[520];
        m[0] = 2; m[4] = 1; m[12] = 7; m[16] = 0; m[260] = 1;
        BitConverter.TryWriteBytes(m.AsSpan(264), 8192UL << 20);
        m[272] = 1;
        Memory(s, m);
        if (s.Facts["gpu.vk.heaps"]["rows"]![0]!.ToJsonString() != "[\"Heap 0\",\"8,192 MB\",\"The card\\u0027s own\"]") yield return $"Vulkan's heaps read as {s.Facts["gpu.vk.heaps"].ToJsonString()}";
        var q = new byte[24];
        q[0] = 0xF; q[4] = 16;
        Queues(s, q, 1);
        if (s.Facts["gpu.vk.queues"]["rows"]![0]!.ToJsonString() != "[\"Family 0\",16,\"Graphics, Compute, Transfer, Sparse binding\"]") yield return $"Vulkan's queues read as {s.Facts["gpu.vk.queues"].ToJsonString()}";
        s.Table("gpu.vk.features", ["Feature", "Support"], rows);
        foreach (string f in GpuApis.FieldsOf("vulkan").Where(f => !s.Facts.ContainsKey(f))) yield return $"Vulkan left out {f}";
    }
}
