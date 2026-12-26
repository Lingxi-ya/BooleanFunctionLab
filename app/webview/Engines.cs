using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace BooleanLab {
internal sealed partial class Host {
    readonly HashSet<Process> engines=new HashSet<Process>();
    Process counter;
    bool Cancel() {
        if(counter==null)return false;
        try {counter.Kill();return true;} catch(InvalidOperationException){return false;}
    }
    void StopAll() {
        foreach(var p in engines.ToArray())try { if(!p.HasExited)p.Kill(); }catch(InvalidOperationException){}
    }
    static string Quote(string value) {
        if(value.IndexOfAny(new[]{'"','\0','\r','\n'})>=0)throw new ArgumentException("参数含非法字符。");
        return "\""+value+new String('\\',value.Length-value.TrimEnd('\\').Length)+"\"";
    }
    static string[] Values(object items) {
        return ((IEnumerable)items).Cast<object>().Select(x=>x.ToString()).ToArray();
    }
    async Task<string> Execute(string program,IEnumerable<string> args,bool counting) {
        if(counting && counter!=null)throw new InvalidOperationException("已有计数任务正在运行。");
        var start=new ProcessStartInfo(Path.Combine(Root,"bin",program),String.Join(" ",args.Select(Quote))) {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Root,
            RedirectStandardError=true,RedirectStandardOutput=true,
            StandardOutputEncoding=Utf8,StandardErrorEncoding=Utf8
        };
        using(var process=Process.Start(start)) {
            engines.Add(process);
            if(counting)counter=process;
            try {
                var stdout=process.StandardOutput.ReadToEndAsync();
                var stderr=process.StandardError.ReadToEndAsync();
                bool completed=await Task.Run(()=>process.WaitForExit(counting?-1:300000));
                if(!completed) {process.Kill();throw new TimeoutException("计算超过 300 秒。");}
                var result=await stdout;
                var message=await stderr;
                if((counting && process.ExitCode!=0) || String.IsNullOrWhiteSpace(result))
                    throw new IOException((result+message).Trim().Length==0?"引擎未返回结果。":(result+message).Trim());
                return result;
            } finally {
                if(counting)counter=null;
                engines.Remove(process);
            }
        }
    }
    Task<string> Count(object list) {
        var args=Values(list);
        if(args.Length<5||args.Length>6||!args[0].StartsWith("--file="))throw new ArgumentException("计数参数缺失。");
        string source=Readable(Full(args[0].Substring(7)));
        if(Ext(source)!=".txt" || !Regex.IsMatch(args[1],@"^--format=(bin|auto|hex)$") ||
          !Regex.IsMatch(args[2],@"^--min-m=\d+$") || !Regex.IsMatch(args[3],@"^--max-m=\d+$") ||
          !Regex.IsMatch(args[4],@"^--threads=\d+$") || (args.Length==6 && args[5]!="--hex-msb"))
            throw new ArgumentException("计数参数无效。");
        return Execute("mspace.exe",args,true);
    }
    string EngineInput(string file) {
        file=Readable(Full(file));
        if(Ext(file)!=".txt")throw new ArgumentException("输入必须先转换为 TXT。");
        return file;
    }
    async Task<object> Analyze(string mode,Map request) {
        bool vector=mode=="vector";
        if(!vector && mode!="scalar")throw new ArgumentException("无效模块。");
        var output=AllowedOutput(Full(Str(request,"outputDir")));
        var input=EngineInput(Str(request,"input"));
        var metrics=request.ContainsKey("metrics")?Values(request["metrics"]):new string[0];
        if(metrics.Any(k=>!Regex.IsMatch(k,@"^[a-z_]+$")))throw new ArgumentException("指标标识无效。");
        var arguments=new List<string>{"--input",input,"--out",output,"--kind",Str(request,"kind"),"--radix",Str(request,"radix"),"--metrics",String.Join(",",metrics)};
        Action<string,string> add=(key,option)=>{
            string s=Regex.Replace(Str(request,key),@"\s+","");
            if(s.Length>0){arguments.Add(option);arguments.Add(s);}
        };
        add("n","--n");
        if(vector) {
            add("m","--m");
            foreach(string k in new[]{"transpose","ddt","lat"})if(Yes(request,k))arguments.Add("--"+k);
        } else {
            if(Str(request,"input2")!="") {
                arguments.Add("--input2");
                arguments.Add(EngineInput(Str(request,"input2")));
            }
            if(metrics.Contains("pc"))add("pcK","--pc-k");
            if(metrics.Contains("ea")) {
                add("eaRows","--ea-rows");add("eaAlpha","--ea-alpha");add("eaBeta","--ea-beta");add("eaEpsilon","--ea-epsilon");
            }
        }
        var json=await Execute(vector?"vbf-core.exe":"bf-core.exe",arguments,false);
        // Only authorize files returned by a successful run under its chosen output directory.
        var result=await Task.Run(()=>Json().Deserialize<Map>(json));
        if(Yes(result,"ok") && result.ContainsKey("files")){
            foreach(var value in Values(result["files"])) {
                var f=Full(value);
                if(!Inside(f,output)||!Regex.IsMatch(Ext(f),@"^\.(txt|csv)$"))throw new IOException("引擎返回的输出路径无效。");
                if(!work.Any(d=>Inside(f,d))) {
                    saved.Add(f);
                    outputs.Add(Path.GetDirectoryName(f));
                }
            }
        }
        return result;
    }
}
}
