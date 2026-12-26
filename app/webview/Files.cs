using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Forms;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string,object>;

namespace BooleanLab {
internal sealed partial class Host {
    const string InputFilter="函数数据|*.txt;*.csv;*.tsv;*.hex;*.json;*.anf;*.bin";
    string Register(string name) {
        var file=Full(name);
        if(!File.Exists(file)||!Regex.IsMatch(Ext(file),@"^\.(txt|csv|tsv|hex|json|anf|bin)$"))
            throw new IOException("请选择 TXT、CSV、TSV、HEX、JSON、ANF 或 BIN 文件。");
        inputs.Add(file);
        return file;
    }
    string[] Pick(bool two) {
        if(MockDialogs)return new[]{"函数.csv","原始.bin","大表.txt"}.Select(x=>Register(Path.Combine(fixture,x))).ToArray();
        using(var picker=new OpenFileDialog{CheckFileExists=true,Multiselect=two,Filter=InputFilter,Title=two?"选择两份函数文件":"选择函数文件"}) {
            if(picker.ShowDialog(this)!=DialogResult.OK)return new string[0];
            if(picker.FileNames.Length>(two?2:1))throw new IOException(two?"最多选择两份函数文件。":"请只选择一份函数文件。");
            return picker.FileNames.Select(Register).ToArray();
        }
    }
    string Readable(string file) {
        if(!inputs.Contains(file) && !saved.Contains(file) && !work.Any(d=>Inside(file,d))) throw new IOException("请从界面选择输入文件。");
        return file;
    }
    string TempFile(string file) {
        if(!work.Contains(Path.GetDirectoryName(file)) || !Regex.IsMatch(Path.GetFileName(file),@"^input[12]\.txt$"))
            throw new IOException("临时文件路径无效。");
        return file;
    }
    void Cleanup(string dir) {
        if(!work.Remove(dir)) return;
        try {Directory.Delete(dir,true);} catch(IOException){} catch(UnauthorizedAccessException){}
    }
    string AllowedOutput(string folder) {
        if(outputs.Contains(folder) || work.Any(d=>Inside(folder,d))) return folder;
        var name=Path.GetFileName(folder);
        var parent=Path.GetDirectoryName(folder);
        if((name=="bf_output"||name=="vbf_output") &&
            (IgnoreCase.Equals(parent,Path.Combine(documents,"BooleanFunctionLab")) ||
            inputs.Any(f=>IgnoreCase.Equals(Path.GetDirectoryName(f),parent)))) return folder;
        throw new IOException("保存目录不可用，请重新选择。");
    }
    static void Unpack(string source,string target,bool vector,int m) {
        if(Ext(source)!=".bin" || m<1 || m>8)throw new IOException("BIN 输入无效。");
        const string digits="0123456789ABCDEF";
        using(var raw=File.OpenRead(source))
        using(var text=new StreamWriter(target,false,Utf8,65536)) {
            if(!vector)text.Write("0x");
            var buffer=new byte[65536];
            var chars=new char[131072];
            int count;
            while((count=raw.Read(buffer,0,buffer.Length))>0){
                int pos=0;
                for(int i=0;i<count;i++){
                    int b=buffer[i];
                    if(vector && b>=(1<<m))throw new IOException("BIN 中有输出超出指定的 m 位。");
                    if(!vector||m>4)chars[pos++]=digits[b>>4];
                    chars[pos++]=digits[b&15];
                }
                text.Write(chars,0,pos);
            }
        }
    }
    static void Atomic(string file,byte[] content) {
        var tmp=Path.Combine(Path.GetDirectoryName(file),"bf-"+Guid.NewGuid().ToString("N")+".tmp");
        try {
            File.WriteAllBytes(tmp,content);
            if(File.Exists(file)) File.Replace(tmp,file,null);
            else File.Move(tmp,file);
        } finally {if(File.Exists(tmp))File.Delete(tmp);}
    }
    Map ReadSettings() {
        if(!File.Exists(settings))return new Map();
        try {return Json().Deserialize<Map>(File.ReadAllText(settings,Utf8))??new Map();}
        catch(ArgumentException){return new Map();}
        catch(InvalidOperationException){return new Map();}
    }
    static void CheckMode(string mode) {
        if(mode!="scalar" && mode!="vector" && mode!="mspace")throw new ArgumentException("未知分析模块。");
    }
    string Preference(string mode) {CheckMode(mode);return Str(ReadSettings(),mode);}
    static string Problem(string folder) {
        if(folder=="")return "";
        if(Path.IsPathRooted(folder) && Directory.Exists(folder)) {
            try {
                var probe=Path.Combine(folder,".bf-check-"+Guid.NewGuid().ToString("N"));
                using(var file=new FileStream(probe,FileMode.CreateNew,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose)){}
                return "";
            } catch(IOException){} catch(UnauthorizedAccessException){}
        }
        return "保存目录不可用或无法写入。请重新连接磁盘后重试、更换文件夹或恢复默认。";
    }
    object SelectFolder(string mode,string action) {
        var folder=Preference(mode);
        if(action=="pick" && MockDialogs)folder=TestFolder(mode);
        else if(action=="pick"){
            using(var dlg=new FolderBrowserDialog{Description="选择结果保存文件夹",ShowNewFolderButton=true}) {
                if(Problem(folder)=="")dlg.SelectedPath=folder;
                if(dlg.ShowDialog(this)==DialogResult.OK)folder=Full(dlg.SelectedPath);
                else action="read";
            }
        } else if(action=="reset")folder="";
        else if(action!="read")throw new ArgumentException("未知目录操作。");
        if(action!="read"){
            var all=ReadSettings();
            if(folder=="")all.Remove(mode);else all[mode]=folder;
            Directory.CreateDirectory(Path.GetDirectoryName(settings));
            Atomic(settings,Utf8.GetBytes(Json().Serialize(all)));
        }
        var issue=Problem(folder);
        if(folder!="" && issue=="")outputs.Add(folder);
        return new {folder=folder,problem=issue};
    }
    string ChooseSave(Map opts,string folder) {
        string name=Path.GetFileName(Str(opts,"defaultPath"));
        var xlsx=Ext(name)==".xlsx";
        if(MockDialogs){
            var file=Path.Combine(fixture,File.Exists(Path.Combine(fixture,name)) && !xlsx ? Path.ChangeExtension(name,".json") : name);
            saveTargets.Add(file);
            return file;
        }
        using(var dlg=new SaveFileDialog{Title=Str(opts,"title"),FileName=name,OverwritePrompt=true,AddExtension=true,
            Filter=xlsx?"Excel 工作簿|*.xlsx":"文本报告|*.txt|Excel 工作簿|*.xlsx|JSON 数据|*.json"}) {
            if(Directory.Exists(folder))dlg.InitialDirectory=folder;
            if(dlg.ShowDialog(this)!=DialogResult.OK)return "";
            var dest=Full(dlg.FileName);
            if(!Regex.IsMatch(Ext(dest),@"^\.(txt|xlsx|json)$"))throw new IOException("请选择有效的报告类型。");
            saveTargets.Add(dest);
            return dest;
        }
    }
    void Write(Map a) {
        var file=FilePath(a);
        var directory=Path.GetDirectoryName(file);
        bool binary=a.ContainsKey("base64");
        if(binary!=(Ext(file)==".xlsx"))throw new IOException("报告类型错误。");
        var bytes=binary?Convert.FromBase64String(Str(a,"base64")):Utf8.GetBytes(Str(a,"text"));
        if(work.Contains(directory)) {
            File.WriteAllBytes(TempFile(file),bytes);
            return;
        }
        if(Yes(a,"create")) {
            AllowedOutput(directory);
            if(!Regex.IsMatch(Path.GetFileName(file),@"^(单输出分析|多输出分析|M子空间计数)(-\d+)?\.txt$"))
                throw new IOException("报告文件名无效。");
            using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write))stream.Write(bytes,0,bytes.Length);
        } else {
            if(!saveTargets.Remove(file))throw new IOException("请先选择另存位置。");
            Atomic(file,bytes);
        }
        saved.Add(file);
    }
}
}
