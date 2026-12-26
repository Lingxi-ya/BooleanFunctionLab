using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
using Map=System.Collections.Generic.Dictionary<string,object>;
namespace BooleanLab {
internal sealed partial class Host {
    string fixture;
    string TestFolder(string mode) {
        return Directory.CreateDirectory(Path.Combine(Test,"用户结果 "+mode)).FullName;
    }
    async Task Smoke(){
        try {
            // Capture a first-run view before any test folders or input paths are shown.
            if (!File.Exists(settings)) {
                await Task.Delay(500);
                using (var file=File.Create(Path.Combine(Test,"start.png")))
                    await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
            }
            fixture=Directory.CreateDirectory(Path.Combine(Test,"输入 "+Guid.NewGuid().ToString("N"))).FullName;
            File.WriteAllText(Path.Combine(fixture,"函数.csv"),"0,1,1,0",Utf8);
            File.WriteAllBytes(Path.Combine(fixture,"原始.bin"),new byte[]{0x4B});
            File.WriteAllText(Path.Combine(fixture,"大表.txt"),new string('0',1<<22),Utf8);
            using(var resource=Assembly.GetExecutingAssembly().GetManifestResourceStream("smoke.js"))
            using(var reader=new StreamReader(resource,Utf8)) {
                var full=Environment.GetEnvironmentVariable("BFL_WV_EXTENDED")=="1";
                await view.CoreWebView2.ExecuteScriptAsync("window.fullTest="+(full?"true":"false")+";"+reader.ReadToEnd());
            }
        }catch(Exception ex){ Fail(ex.ToString()); }
    }
    async Task EndSmoke(Map data){
        try {
            using(var file=File.Create(Path.Combine(Test,"screen.png")))
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
            File.WriteAllText(Path.Combine(Test,"result.json"),Json().Serialize(data),Utf8);
            Close();
        } catch(Exception e){ Fail(e.ToString()); }
    }
}
}
