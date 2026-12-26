#define NOMINMAX
#include <windows.h>
#include <algorithm>
#include <array>
#include <bit>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <future>
#include <iomanip>
#include <iostream>
#include <limits>
#include <map>
#include <optional>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <unordered_map>
#include <vector>

namespace fs = std::filesystem;
using U = std::uint32_t;
using Count = std::uint64_t;
constexpr int max_bits = 26;
static int spectrum_limit(int n) { return n <= 22 ? 34 : 30; }
constexpr int text_anf_bits = 16;

static void check_dimensions(int n, int m) {
    if (n < 1 || n > max_bits || m < 1 || m > n)
        throw std::runtime_error("输入要求 1≤m≤n≤" + std::to_string(max_bits) + "。");
}

static std::string utf8(const std::wstring& wide) {
    if (wide.empty()) return {};
    int count = WideCharToMultiByte(CP_UTF8, 0, wide.data(), int(wide.size()), nullptr, 0, nullptr, nullptr);
    std::string out(count, '\0');
    WideCharToMultiByte(CP_UTF8, 0, wide.data(), int(wide.size()), out.data(), count, nullptr, nullptr);
    return out;
}
static std::string json_string(std::string_view s) {
    std::string out = "\"";
    for (unsigned char c : s) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else if (c < 32) { char buf[7]; snprintf(buf, sizeof(buf), "\\u%04x", c); out += buf; }
        else out += char(c);
    }
    return out + '"';
}
static int positive_int(const std::string& raw, const char* name) {
    if (raw.empty() || raw.find_first_not_of("0123456789") != std::string::npos) throw std::runtime_error(std::string(name) + " 必须为正整数。");
    long long v = std::stoll(raw);
    if (v < 1 || v > 1000000) throw std::runtime_error(std::string(name) + " 超出范围。");
    return int(v);
}
static std::ifstream open_table(const fs::path& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("无法读取输入文件。");
    char prefix[3]{};
    in.read(prefix, 3);
    if (in.gcount() != 3 || std::string_view(prefix, 3) != "\xEF\xBB\xBF") {
        in.clear(); in.seekg(0);
    }
    return in;
}
static void write_file(const fs::path& path, const std::string& text) {
    std::ofstream out(path, std::ios::binary);
    if (!out) throw std::runtime_error("无法创建结果文件。");
    out.write(text.data(), std::streamsize(text.size()));
    if (!out) throw std::runtime_error("写入结果文件失败。");
}
static std::string hex_fixed(U value, int bits) {
    std::ostringstream out;
    out << "0x" << std::uppercase << std::hex << std::setw((bits + 3) / 4) << std::setfill('0') << value;
    return out.str();
}
static std::string bits_fixed(U value, int width) {
    std::string result(width, '0');
    for (int i = 0; i < width; ++i) result[i] = ((value >> (width - 1 - i)) & 1) ? '1' : '0';
    return result;
}
struct Function {
    int n = 0, m = 0;
    std::vector<U> truth;
    fs::path source;
    bool permutation() const {
        if (n != m) return false;
        std::vector<bool> seen(size_t(1) << m, false);
        for (U y : truth) { if (seen[y]) return false; seen[y] = true; }
        return true;
    }
};
// One output word holds the coefficients of all coordinates at a monomial.
static void word_mobius(std::vector<U>& values) {
    for (size_t step = 1; step < values.size(); step *= 2)
        for (size_t base = 0; base < values.size(); base += 2*step)
            for (size_t j = 0; j < step; ++j)
                values[base+step+j] ^= values[base+j];
}
static std::string compact_anf_line(const std::string& line) {
    std::string compact;
    for (unsigned char c : line) if (c != ' ' && c != '\t' && c != '\r' && c != '\n') compact += char(c);
    return compact;
}
static bool looks_like_anf(const fs::path& path) {
    auto in = open_table(path);
    in >> std::ws;
    if (in.peek() == 'n') { in.ignore(std::numeric_limits<std::streamsize>::max(), '\n'); in >> std::ws; }
    const int first = in.get();
    if (first != 'f' && first != 'F') return false;
    in >> std::ws;
    if (!std::isdigit(in.peek())) return false;
    while (std::isdigit(in.peek())) in.get();
    in >> std::ws;
    return in.peek() == '=';
}
static Function load_anf_function(const fs::path& path, int n_arg, int m_arg) {
    auto input = open_table(path);
    std::string line, header;
    while (std::getline(input, line)) {
        header = compact_anf_line(line);
        if (!header.empty()) break;
    }
    if (header.rfind("n=", 0) != 0) throw std::runtime_error("多输出 ANF 首行须写 n=<输入位数>; m=<输出位数>。");
    size_t semicolon = header.find(';');
    if (semicolon == std::string::npos || header.compare(semicolon + 1, 2, "m=") != 0)
        throw std::runtime_error("多输出 ANF 首行须写 n=<输入位数>; m=<输出位数>。");
    std::string m_text = header.substr(semicolon + 3);
    if (!m_text.empty() && m_text.back() == ';') m_text.pop_back();
    int n = positive_int(header.substr(2, semicolon - 2), "n");
    int m = positive_int(m_text, "m");
    check_dimensions(n, m);
    if ((n_arg && n_arg != n) || (m_arg && m_arg != m))
        throw std::runtime_error("界面中的 n、m 与 ANF 文件首行声明不一致。");
    const size_t count = size_t(1) << n;
    Function f{n, m, std::vector<U>(count, 0), path};
    std::vector<bool> seen(m, false);
    for (; std::getline(input, line);) {
        std::string clean = compact_anf_line(line);
        if (clean.empty()) continue;
        if (clean[0] != 'f' && clean[0] != 'F') throw std::runtime_error("ANF 坐标行须写成 f1 = 表达式。");
        size_t pos = 1;
        while (pos < clean.size() && std::isdigit((unsigned char)clean[pos])) ++pos;
        if (pos == 1 || pos >= clean.size() || clean[pos] != '=') throw std::runtime_error("ANF 坐标行须写成 f1 = 表达式。");
        int index = positive_int(clean.substr(1, pos - 1), "坐标下标");
        if (index > m) throw std::runtime_error("ANF 坐标下标超过 m。");
        if (seen[index - 1]) throw std::runtime_error("ANF 中的 f" + std::to_string(index) + " 重复。");
        seen[index - 1] = true;
        std::string expr = clean.substr(pos + 1);
        const std::string xor_sign = "\xE2\x8A\x95";
        for (size_t at = 0; (at = expr.find(xor_sign, at)) != std::string::npos;) expr.replace(at, xor_sign.size(), "+");
        if (expr.empty()) throw std::runtime_error("ANF 的 f" + std::to_string(index) + " 表达式为空。");
        const U coordinate_bit = U(1) << (m-index);
        size_t start = 0;
        while (start < expr.size()) {
            size_t end = expr.find('+', start);
            if (end == std::string::npos) end = expr.size();
            if (end == start) throw std::runtime_error("ANF 的 f" + std::to_string(index) + " 出现空项或连续加号。");
            std::string term = expr.substr(start, end - start);
            if (term == "1") f.truth[0] ^= coordinate_bit;
            else if (term != "0") {
                U mask = 0;
                size_t cursor = 0;
                while (cursor < term.size()) {
                    if (term[cursor] != 'x' && term[cursor] != 'X') throw std::runtime_error("ANF 单项式语法错误：" + term);
                    size_t digit_start = ++cursor;
                    while (cursor < term.size() && std::isdigit((unsigned char)term[cursor])) ++cursor;
                    if (cursor == digit_start) throw std::runtime_error("ANF 变量缺少下标：" + term);
                    int variable = positive_int(term.substr(digit_start, cursor - digit_start), "变量下标");
                    if (variable > n) throw std::runtime_error("ANF 变量下标超过 n。");
                    mask |= U(1) << (n - variable);
                    if (cursor < term.size() && term[cursor] == '*') {
                        ++cursor;
                        if (cursor == term.size()) throw std::runtime_error("ANF 单项式末尾不能是乘号。");
                    }
                }
                f.truth[mask] ^= coordinate_bit;
            }
            if (end == expr.size()) break;
            start = end + 1;
            if (start == expr.size()) throw std::runtime_error("ANF 表达式不能以加号结尾。");
        }
    }
    for (int i = 0; i < m; ++i) if (!seen[i]) throw std::runtime_error("ANF 缺少坐标函数 f" + std::to_string(i + 1) + "。");
    word_mobius(f.truth);
    return f;
}
static int digit_value(unsigned char c) {
    return c >= '0' && c <= '9' ? c-'0' : c >= 'A' && c <= 'F' ? c-'A'+10 :
           c >= 'a' && c <= 'f' ? c-'a'+10 : -1;
}
static bool separator(unsigned char c) {
    return std::isspace(c) || c == ',' || c == ';' || c == '|';
}
static Function load_function(const fs::path& path, int n_arg, int m_arg, const std::string& radix) {
    if (radix != "bin" && radix != "hex") throw std::runtime_error("输入进制必须为 bin 或 hex。");
    auto in = open_table(path);
    in >> std::ws;
    const bool hex = radix == "hex";
    // The legacy normalized binary file includes a dimension header.
    if (in.peek() == 'n') {
        std::string header;
        std::getline(in,header);
        header = compact_anf_line(header);
        const auto sep = header.find(";m=");
        if (sep == std::string::npos || !header.starts_with("n="))
            throw std::runtime_error("真值表首行维数声明无效。");
        int n = positive_int(header.substr(2,sep-2),"n");
        int m = positive_int(header.substr(sep+3),"m");
        check_dimensions(n,m);
        if ((n_arg && n_arg != n) || (m_arg && m_arg != m))
            throw std::runtime_error("指定 n、m 与真值表首行不一致。");
        n_arg=n; m_arg=m;
    }
    if (n_arg > max_bits || m_arg > max_bits) throw std::runtime_error("输入位数或输出位数超出范围。");
    if (!m_arg) {
        while (in.peek()!=EOF && separator((unsigned char)in.peek())) in.get();
        const auto pos = in.tellg();
        std::string first;
        while (in.peek()!=EOF && !separator((unsigned char)in.peek()) && first.size() <= max_bits+2)
            first += char(in.get());
        if (hex && (first.starts_with("0x") || first.starts_with("0X"))) first.erase(0,2);
        m_arg = int(first.size()) * (hex ? 4 : 1);
        if (m_arg < 1 || m_arg > max_bits) throw std::runtime_error("无法推断输出位数，请指定 m。");
        in.clear(); in.seekg(pos);
    }
    const int width = hex ? (m_arg+3)/4 : m_arg;
    const U limit = U(1) << (n_arg ? n_arg : max_bits);
    Function f{0,m_arg,{},path};
    if (n_arg) f.truth.reserve(limit);
    const U max_value = U(1) << m_arg;
    U value = 0;
    int digits = 0;
    bool prefix = false, separated = false;
    size_t token_start = 0;
    auto finish_word = [&] {
        if (value >= max_value) throw std::runtime_error("输出词的值超过 m 位范围。");
        if (f.truth.size() >= limit) throw std::runtime_error("输出词数超出输入位数允许范围。");
        f.truth.push_back(value);
        value = 0; digits = 0;
    };
    auto finish_token = [&] {
        if (!digits && !prefix) return;
        if (digits != width || (separated && token_start != f.truth.size()))
            throw std::runtime_error("第 " + std::to_string(f.truth.size()+1) + " 个输出词宽度不等于指定 m。");
        finish_word();
        prefix = false;
        separated = true;
    };
    std::vector<char> block(1<<18);
    while (in.read(block.data(), std::streamsize(block.size())) || in.gcount()) {
        for (std::streamsize i=0; i<in.gcount(); ++i) {
            unsigned char c = (unsigned char)block[size_t(i)];
            if (separator(c)) { finish_token(); continue; }
            if (separated && !digits && !prefix) {
                if (token_start == 0 && f.truth.size() > 1)
                    throw std::runtime_error("请统一使用逐词或连续定宽格式。");
                token_start = f.truth.size();
            }
            if (hex && !prefix && digits == 1 && !value && token_start == f.truth.size() &&
                (c=='x' || c=='X')) { digits = 0; prefix = true; continue; }
            int d = digit_value(c);
            if (d<0 || d >= (hex?16:2)) throw std::runtime_error("第 " + std::to_string(f.truth.size()+1) + " 个输出词含非法字符。");
            if (digits == width) {
                if (separated) throw std::runtime_error("输出词宽度不等于指定 m。");
                finish_word();
            }
            value = (value << (hex?4:1)) | U(d);
            ++digits;
        }
    }
    if (in.bad()) throw std::runtime_error("读取真值表时发生错误。");
    finish_token();
    if (f.truth.size()<2 || !std::has_single_bit(f.truth.size())) throw std::runtime_error("输出词数须为 2^n，且至少为 2。");
    f.n = int(std::bit_width(f.truth.size())-1);
    if (n_arg && n_arg!=f.n) throw std::runtime_error("输入词数与指定 n 不一致。");
    check_dimensions(f.n,m_arg);
    return f;
}
static Function load_transposed_function(const fs::path& path, int n, int m, const std::string& radix) {
    check_dimensions(n, m);
    if (radix != "bin" && radix != "hex") throw std::runtime_error("输入进制必须为 bin 或 hex。");
    const size_t count = size_t(1) << n;
    auto input = open_table(path);
    Function f{n, m, std::vector<U>(count, 0), path};
    const bool hex = radix=="hex";
    const size_t length = hex ? (count+3)/4 : count;
    int row=0;
    for (std::string line; std::getline(input,line);) {
        line.erase(std::remove_if(line.begin(),line.end(),separator),line.end());
        if (line.empty()) continue;
        ++row;
        if (row>m) break;
        std::string_view digits(line);
        if (hex ? (digits.starts_with("0x") || digits.starts_with("0X")) :
                  (digits.starts_with("0b") || digits.starts_with("0B"))) digits.remove_prefix(2);
        const auto label = "转置真值表第 " + std::to_string(row) + " 行";
        if (digits.size()!=length)
            throw std::runtime_error(label + "须有 " + std::to_string(length) + (hex?" 个十六进制位。":" 个二进制位。"));
        size_t x = 0;
        for (unsigned char c : digits) {
            const int d = digit_value(c);
            if (d<0 || d >= (hex?16:2))
                throw std::runtime_error(label + (hex?"含非法十六进制字符。":"含非法二进制字符。"));
            if (hex && count==2 && d>=4) throw std::runtime_error(label+"的高位填充必须为 0。");
            for (int bit = hex ? (count==2?1:3) : 0; bit>=0; --bit)
                f.truth[x++] |= U((d>>bit)&1) << (m-row);
        }
    }
    if (input.bad()) throw std::runtime_error("读取转置真值表失败。");
    if (row!=m) throw std::runtime_error("转置真值表须有恰好 m=" + std::to_string(m) + " 个非空坐标行。");
    return f;
}
static int parity(U v) { return std::popcount(v) & 1; }
static std::vector<std::uint8_t> component(const Function& f, U b) {
    std::vector<std::uint8_t> out(f.truth.size());
    for (size_t x = 0; x < out.size(); ++x) out[x] = std::uint8_t(parity(b & f.truth[x]));
    return out;
}
static std::vector<std::int32_t> fwht(std::vector<std::int32_t> a) {
    for (size_t len = 1; len < a.size(); len <<= 1) for (size_t i = 0; i < a.size(); i += 2 * len)
        for (size_t j = 0; j < len; ++j) { auto u = a[i+j], v = a[i+j+len]; a[i+j] = u+v; a[i+j+len] = u-v; }
    return a;
}
struct Session {
    const Function& f;
    std::unordered_map<U, std::vector<std::int32_t>> walsh_cache;
    std::vector<U> coefficients;
    explicit Session(const Function& source) : f(source) {}
    const std::vector<std::int32_t>& walsh(U b) {
        auto it = walsh_cache.find(b);
        if (it != walsh_cache.end()) return it->second;
        std::vector<std::int32_t> signs(f.truth.size());
        for (size_t x = 0; x < signs.size(); ++x) signs[x] = parity(b & f.truth[x]) ? -1 : 1;
        return walsh_cache.emplace(b, fwht(std::move(signs))).first->second;
    }
    const std::vector<U>& anf_words() {
        if (coefficients.empty()) {
            coefficients = f.truth;
            word_mobius(coefficients);
        }
        return coefficients;
    }
    std::vector<std::uint8_t> anf(U b) {
        const auto& words = anf_words();
        std::vector<std::uint8_t> a(words.size());
        for (size_t i = 0; i < a.size(); ++i) a[i] = uint8_t(parity(words[i] & b));
        return a;
    }
};
// The minimum degree reaches d exactly when the coefficient words of
// monomials of degree >= d first span the full output space. A dependent
// coordinate family has a zero component (represented by degree -1).
struct WordSpan {
    std::array<U, max_bits> pivots{};
    int rank = 0;
    void insert(U v) {
        while (v) {
            const int j = int(std::bit_width(v)) - 1;
            if (pivots[j]) v ^= pivots[j];
            else { pivots[j] = v; ++rank; break; }
        }
    }
};
struct DegreeProfile {
    std::array<int, max_bits> coordinates;
    int minimum = -1;
    int maximum = -1;
    U max_bit = 1;
    explicit DegreeProfile(Session& session) {
        const auto& a = session.anf_words();
        const auto& f = session.f;
        std::array<WordSpan, max_bits+1> layers{};
        std::array<U, max_bits+1> present{};
        for (U x = 0; x < a.size(); ++x) if (a[x]) {
            const int d = std::popcount(x);
            present[d] |= a[x];
            if (layers[d].rank < f.m) layers[d].insert(a[x]);
        }
        coordinates.fill(-1);
        WordSpan all;
        for (int d = f.n; d >= 0; --d) {
            if (present[d] && maximum < 0) {
                maximum = d;
                max_bit = U(1) << std::countr_zero(present[d]);
            }
            for (int j = 0; j < f.m; ++j) {
                if ((present[d] & (U(1) << j)) && coordinates[j] < 0) coordinates[j] = d;
                if (minimum < 0) all.insert(layers[d].pivots[j]);
            }
            if (minimum < 0 && all.rank == f.m) minimum = d;
        }
    }
};
static int degree(const std::vector<std::uint8_t>& anf) {
    int result = -1;
    for (size_t mask = 0; mask < anf.size(); ++mask) if (anf[mask]) result = std::max(result, int(std::popcount(U(mask))));
    return result;
}
static std::string anf_text(const std::vector<std::uint8_t>& anf, int n) {
    std::vector<std::string> terms;
    for (size_t mask = 0; mask < anf.size(); ++mask) if (anf[mask]) {
        if (!mask) { terms.push_back("1"); continue; }
        std::string term;
        for (int i = 1; i <= n; ++i) if (mask & (size_t(1) << (n-i))) {
            if (!term.empty()) term += '*';
            term += "x" + std::to_string(i);
        }
        terms.push_back(term);
    }
    if (terms.empty()) return "0";
    std::string out;
    for (size_t i = 0; i < terms.size(); ++i) { if (i) out += " + "; out += terms[i]; }
    return out;
}
static std::vector<U> output_histogram(const Function& f) {
    std::vector<U> counts(size_t(1) << f.m, 0);
    for (U value : f.truth) ++counts[value];
    return counts;
}
static std::vector<Count> ddt_row(const Function& f, U a) {
    std::vector<Count> row(size_t(1) << f.m, 0);
    for (U x = 0; x < f.truth.size(); ++x) ++row[f.truth[x] ^ f.truth[x ^ a]];
    return row;
}
static bool has_annihilator(const std::vector<std::uint8_t>& truth, int d, bool complement) {
    std::vector<U> monos;
    for (U mask = 0; mask < truth.size(); ++mask) if (std::popcount(mask) <= d) monos.push_back(mask);
    const size_t columns = monos.size(), words = (columns + 63) / 64;
    std::vector<std::vector<std::uint64_t>> basis(columns);
    size_t rank = 0;
    for (U x = 0; x < truth.size(); ++x) {
        if ((truth[x] ^ std::uint8_t(complement)) == 0) continue;
        std::vector<std::uint64_t> row(words, 0);
        for (size_t j = 0; j < columns; ++j) if ((x & monos[j]) == monos[j]) row[j / 64] |= std::uint64_t(1) << (j % 64);
        for (size_t j = 0; j < columns; ++j) if (row[j / 64] & (std::uint64_t(1) << (j % 64))) {
            if (basis[j].empty()) { basis[j] = std::move(row); ++rank; break; }
            for (size_t k = j / 64; k < words; ++k) row[k] ^= basis[j][k];
        }
        if (rank == columns) return false;
    }
    return rank < columns;
}
static int component_ai(const std::vector<std::uint8_t>& truth, int n) {
    for (int d = 0; d <= (n + 1) / 2; ++d) if (has_annihilator(truth, d, false) || has_annihilator(truth, d, true)) return d;
    return -1;
}
struct Result { std::string id, title, value, detail; };
static Result result(std::string id, std::string title, std::string value, std::string detail = {}) { return {std::move(id), std::move(title), std::move(value), std::move(detail)}; }
static std::string result_json(const Result& r) {
    return "{\"id\":" + json_string(r.id) + ",\"title\":" + json_string(r.title) + ",\"value\":" + json_string(r.value) + ",\"detail\":" + json_string(r.detail) + "}";
}
static std::string decimal(long double v, int places = 6) {
    std::ostringstream s; s << std::fixed << std::setprecision(places) << v; return s.str();
}
static std::set<std::string> parse_metrics(const std::string& csv) {
    const std::set<std::string> valid = {"balance","image_size","fibers","coordinate_weights","coordinate_degrees","fixed_points","max_degree","min_degree","ai","nonlinearity","resiliency","bent","almost_optimal","diff_uniformity","diff_probability","diff_deviation","diff_stddev","pn","apn","linearity","linear_bias","linear_probability","ab"};
    std::set<std::string> out; std::istringstream stream(csv);
    for (std::string id; std::getline(stream, id, ',');) {
        if (id.empty()) continue;
        if (!valid.contains(id)) throw std::runtime_error("未知指标：" + id);
        out.insert(id);
    }
    return out;
}
static bool wants(const std::set<std::string>& metrics, const std::string& id) { return metrics.contains(id); }
struct Summary {
    std::optional<int> nonlinearity;
    std::optional<U> weak_b, weak_a;
    std::optional<int> linear_max;
    std::optional<U> linear_a, linear_b;
    std::optional<Count> delta, max_deviation;
    std::optional<U> diff_a, diff_b;
    std::optional<long double> stddev;
};
// Large inputs use aggregate statistics only. Retain one temporary array per
// worker, never the complete collection of component spectra.
struct SpectrumStats {
    int peak = 0;
    int order = max_bits+1;
};
// The first stages act on disjoint contiguous intervals. Complete those
// stages within a 64 KiB tile before reading the next one on large inputs.
static void transform_tiles(std::vector<int32_t>& w) {
    const size_t tile = size_t(1) << 14;
    auto stages = [&](size_t base, size_t size, size_t first) {
        for (size_t step = first; step < size; step *= 2)
            for (size_t i = base; i < base + size; i += 2*step)
                for (size_t j = 0; j < step; ++j) {
                    const auto left = w[i+j], right = w[i+j+step];
                    w[i+j] = left + right;
                    w[i+j+step] = left - right;
                }
    };
    for (size_t base = 0; base < w.size(); base += tile) stages(base, tile, 1);
    stages(0, w.size(), tile);
}
static SpectrumStats spectrum_stats(const Function& f, bool need_order) {
    const U end = U(1) << f.m;
    const U workers = std::min({std::max(1u, std::thread::hardware_concurrency()),
        U(8), end-1, std::max(U(1), U((size_t(256) << 20) / (4*f.truth.size())))});
    auto scan = [&](U start) {
        SpectrumStats part;
        std::vector<int32_t> w(f.truth.size());
        for (U b = start; b < end; b += workers) {
            for (size_t i = 0; i < w.size(); ++i) w[i] = 1 - 2*parity(f.truth[i] & b);
            if (f.n > 18) transform_tiles(w);
            else w = fwht(std::move(w));
            for (U i = 0; i < w.size(); ++i) {
                part.peak = std::max(part.peak, std::abs(w[i]));
                if (need_order && part.order && w[i] && std::popcount(i) < part.order)
                    part.order = std::popcount(i);
            }
        }
        return part;
    };
    std::vector<std::future<SpectrumStats>> pending;
    for (U i = 2; i <= workers; ++i) pending.emplace_back(std::async(std::launch::async, scan, i));
    auto stats = scan(1);
    for (auto& future : pending) {
        const auto other = future.get();
        stats.peak = std::max(stats.peak, other.peak);
        stats.order = std::min(stats.order, other.order);
    }
    return stats;
}
static std::string csv_table(const Function& f, bool differential, Session& session) {
    const U N = U(f.truth.size()), M = U(1) << f.m;
    std::ostringstream out;
    out << (differential ? "input_difference/output_difference" : "input_mask/output_mask");
    for (U b = 0; b < M; ++b) out << ',' << hex_fixed(b, f.m);
    out << '\n';
    std::vector<std::vector<std::int32_t>> lat;
    if (!differential) { lat.reserve(M); for (U b = 0; b < M; ++b) lat.push_back(session.walsh(b)); }
    for (U a = 0; a < N; ++a) {
        out << hex_fixed(a, f.n);
        if (differential) { auto row = ddt_row(f, a); for (Count v : row) out << ',' << v; }
        else for (U b = 0; b < M; ++b) out << ',' << lat[b][a];
        out << '\n';
    }
    return out.str();
}
static fs::path new_output_dir(const fs::path& desired) {
    if (!fs::exists(desired)) { fs::create_directories(desired); return desired; }
    if (!fs::is_directory(desired)) throw std::runtime_error("输出路径不是文件夹。");
    if (fs::directory_iterator(desired) == fs::directory_iterator()) return desired;
    for (int i = 2; i < 10000; ++i) {
        fs::path candidate = desired / (L"run-" + std::to_wstring(i));
        if (!fs::exists(candidate)) { fs::create_directories(candidate); return candidate; }
    }
    throw std::runtime_error("无法创建新的运行目录。");
}
static std::string paths_json(const std::vector<fs::path>& paths) {
    std::string out = "[";
    for (size_t i = 0; i < paths.size(); ++i) { if (i) out += ','; out += json_string(utf8(paths[i].wstring())); }
    return out + "]";
}
static std::vector<fs::path> export_results(const Function& f, Session& session, const fs::path& base, bool want_ddt, bool want_lat) {
    fs::path dir = new_output_dir(base);
    if (f.n > text_anf_bits) {
        // Large results use one fixed-width hexadecimal output word per line.
        const auto target = dir / L"Truth_table_hex.txt";
        const auto temp = dir / L"Truth_table_hex.txt.part";
        try {
            std::ofstream out(temp, std::ios::binary);
            if (!out) throw std::runtime_error("无法创建十六进制真值表。");
            const int width=(f.m+3)/4;
            std::string block;
            block.reserve((1<<18)+8);
            for (U value : f.truth) {
                for (int digit=width-1; digit>=0; --digit)
                    block += "0123456789ABCDEF"[(value >> (4*digit)) & 15];
                block += '\n';
                if (block.size() >= (1<<18)) {
                    out.write(block.data(),std::streamsize(block.size()));
                    if (!out) throw std::runtime_error("写入十六进制真值表失败。");
                    block.clear();
                }
            }
            out.write(block.data(),std::streamsize(block.size()));
            out.close();
            if (!out) throw std::runtime_error("写入十六进制真值表失败。");
            fs::rename(temp,target);
        } catch (...) {
            std::error_code ignored;
            fs::remove(temp,ignored);
            throw;
        }
        return {target};
    }
    std::vector<fs::path> paths;
    auto add = [&](const wchar_t* name, const std::string& content) { fs::path p = dir / name; write_file(p, content); paths.push_back(p); };
    std::string truth = "n=" + std::to_string(f.n) + "; m=" + std::to_string(f.m) + "\n";
    for (U y : f.truth) truth += bits_fixed(y, f.m) + "\n";
    add(L"Truth_table.txt", truth);
    std::string anf = "n=" + std::to_string(f.n) + "; m=" + std::to_string(f.m) + "\n";
    for (int i = 1; i <= f.m; ++i) anf += "f" + std::to_string(i) + " = " + anf_text(session.anf(U(1) << (f.m-i)), f.n) + "\n";
    add(L"ANF.txt", anf);
    if (want_ddt) add(L"DDT.csv", csv_table(f, true, session));
    if (want_lat) add(L"LAT.csv", csv_table(f, false, session));
    return paths;
}
int wmain(int argc, wchar_t** argv) {
    try {
        fs::path input, output;
        int n_arg = 0, m_arg = 0;
        std::string radix = "hex", kind = "auto", metrics_csv;
        bool want_ddt = false, want_lat = false, transpose = false;
        for (int i = 1; i < argc; ++i) {
            std::wstring key = argv[i];
            if (key == L"--ddt") { want_ddt = true; continue; }
            if (key == L"--lat") { want_lat = true; continue; }
            if (key == L"--transpose") { transpose = true; continue; }
            if (++i >= argc) throw std::runtime_error("命令行参数缺少值。");
            std::wstring value = argv[i];
            if (key == L"--input") input = value;
            else if (key == L"--out") output = value;
            else if (key == L"--n") n_arg = positive_int(utf8(value), "n");
            else if (key == L"--m") m_arg = positive_int(utf8(value), "m");
            else if (key == L"--radix") radix = utf8(value);
            else if (key == L"--kind") kind = utf8(value);
            else if (key == L"--metrics") metrics_csv = utf8(value);
            else throw std::runtime_error("未知命令行参数：" + utf8(key));
        }
        if (input.empty()) throw std::runtime_error("缺少输入 TXT 文件。");
        if (kind != "auto" && kind != "truth" && kind != "anf") throw std::runtime_error("输入类型无效。");
        auto metrics = parse_metrics(metrics_csv);
        if (kind == "auto") kind = looks_like_anf(input) ? "anf" : "truth";
        else if (kind == "truth" && looks_like_anf(input)) throw std::runtime_error("文件含 ANF 坐标函数，不能按真值表读取。");
        const bool effective_transpose = transpose && kind != "anf";
        Function f = kind == "anf" ? load_anf_function(input, n_arg, m_arg) :
            effective_transpose ? load_transposed_function(input, n_arg, m_arg, radix) : load_function(input, n_arg, m_arg, radix);
        Session session(f);
        const U N = U(f.truth.size()), M = U(1) << f.m;
        const Count expected = N / M;
        std::vector<Result> results;
        Summary summary;
        auto add = [&](const std::string& id, const std::string& title, const std::string& value, const std::string& detail = "") { if (wants(metrics,id)) results.push_back(result(id,title,value,detail)); };
        if ((want_ddt || want_lat) && std::uint64_t(N)*M > 131072)
            throw std::runtime_error("完整 DDT/LAT 超过 131072 个单元上限；可只选摘要指标。");
        const bool extended = f.n > 12 || f.m > 8;
        const int spectrum_bits = spectrum_limit(f.n);
        const bool spectrum_ok = f.n + f.m <= spectrum_bits;
        if (extended) {
            if (want_ddt || want_lat) throw std::runtime_error("完整表格要求 n≤12 且 m≤8。");
            static const std::set<std::string> basic = {"balance","image_size","fibers","coordinate_weights","coordinate_degrees","fixed_points","max_degree","min_degree","ai"};
            static const std::set<std::string> aggregate = {"nonlinearity","resiliency","bent","almost_optimal"};
            for (auto it = metrics.begin(); it != metrics.end();) {
                if (basic.contains(*it) || (spectrum_ok && aggregate.contains(*it))) { ++it; continue; }
                results.push_back(result(*it, *it, "超出范围", aggregate.contains(*it) ?
                    "全分量频谱统计要求 n+m≤" + std::to_string(spectrum_bits) : "该项要求 n≤12、m≤8"));
                it = metrics.erase(it);
            }
        }
        if (wants(metrics,"balance") || wants(metrics,"image_size") || wants(metrics,"fibers")) {
            auto hist = output_histogram(f);
            const auto missing = std::count(hist.begin(), hist.end(), Count(0));
            const auto [lo, hi] = std::minmax_element(hist.begin(), hist.end());
            const bool balanced = *lo == expected && *hi == expected;
            add("balance", "平衡性", balanced ? "满足" : "不满足", "每个输出值应出现 " + std::to_string(expected) + " 次；置换=" + (f.n == f.m && !missing ? "是" : "否"));
            add("image_size", "像集大小", std::to_string(M - missing), "共 " + std::to_string(M) + " 个可能输出，缺失 " + std::to_string(missing) + " 个");
            if (wants(metrics,"fibers")) {
                std::map<Count, Count> spectrum;
                for (Count size : hist) ++spectrum[size];
                std::string detail;
                for (auto [size, count] : spectrum) {
                    if (!detail.empty()) detail += "，";
                    detail += std::to_string(size) + " 个原像的输出有 " + std::to_string(count) + " 个";
                }
                add("fibers", "原像大小分布", std::to_string(*lo) + " – " + std::to_string(*hi), detail);
            }
        }
        if (wants(metrics,"fixed_points")) {
            if (f.n != f.m) add("fixed_points", "不动点数", "不适用", "要求输入输出位数相同");
            else {
                U count = 0;
                for (U x = 0; x < N; ++x) if (f.truth[x] == x) ++count;
                add("fixed_points", "不动点数", std::to_string(count), "满足 F(x) = x 的输入个数");
            }
        }
        if (wants(metrics,"coordinate_weights")) {
            int balanced = 0;
            std::string detail;
            for (int i = 1; i <= f.m; ++i) {
                const U bit = U(1) << (f.m-i);
                const auto weight = std::count_if(f.truth.begin(), f.truth.end(), [bit](U y){ return (y & bit) != 0; });
                if (weight == N/2) ++balanced;
                if (i > 1) detail += "，";
                detail += "f" + std::to_string(i) + "=" + std::to_string(weight);
            }
            add("coordinate_weights", "坐标汉明重量", std::to_string(balanced) + "/" + std::to_string(f.m) + " 平衡", detail);
        }
        std::optional<DegreeProfile> degrees;
        if (wants(metrics,"coordinate_degrees") || wants(metrics,"max_degree") || wants(metrics,"min_degree") ||
            (wants(metrics,"ai") && (f.n > 8 || f.m > 6))) degrees.emplace(session);
        if (wants(metrics,"coordinate_degrees")) {
            std::string detail;
            for (int i = 1; i <= f.m; ++i) {
                const int d = degrees->coordinates[f.m-i];
                if (i > 1) detail += "，";
                detail += "f" + std::to_string(i) + "=" + (d < 0 ? "零多项式" : std::to_string(d));
            }
            add("coordinate_degrees", "坐标代数次数", std::to_string(f.m) + " 个坐标", detail);
        }
        if (wants(metrics,"max_degree") || wants(metrics,"min_degree")) {
            const int max_d = degrees->maximum, min_d = degrees->minimum;
            add("max_degree", "最大代数次数", max_d < 0 ? "零多项式" : std::to_string(max_d), "分量掩码 " + hex_fixed(degrees->max_bit, f.m));
            std::string detail = "按各次 ANF 系数的秩计算全部非零分量的最小次数";
            if (!extended && wants(metrics,"min_degree")) {
                // Retain the small-input detail displayed by previous releases.
                for (U b = 1; b < M; ++b) if (degree(session.anf(b)) == min_d) {
                    detail = "分量掩码 " + hex_fixed(b, f.m);
                    break;
                }
            }
            add("min_degree", "最小代数次数", min_d < 0 ? "零多项式" : std::to_string(min_d), detail);
        }
        if (wants(metrics,"ai")) {
            if (f.n > 8 || f.m > 6) {
                if (degrees->minimum <= 0) add("ai", "代数免疫阶 AI", "0", "存在常数分量");
                else if (degrees->minimum == 1) add("ai", "代数免疫阶 AI", "1", "存在仿射分量，且没有常数分量");
                else add("ai", "代数免疫阶 AI", "超出范围", "一般函数精确求解上限 n≤8、m≤6");
            }
            else { int best = f.n + 1; U best_b = 0; for (U b = 1; b < M; ++b) { int ai = component_ai(component(f,b),f.n); if (ai < best) { best = ai; best_b = b; } if (best == 0) break; } add("ai", "代数免疫阶 AI", std::to_string(best), "最弱分量掩码 " + hex_fixed(best_b,f.m)); }
        }
        bool need_nl = wants(metrics,"nonlinearity") || wants(metrics,"bent") || wants(metrics,"almost_optimal") || wants(metrics,"ab");
        bool need_res = wants(metrics,"resiliency");
        bool need_linear = wants(metrics,"linearity") || wants(metrics,"linear_bias") || wants(metrics,"linear_probability");
        if (extended && (need_nl || need_res)) {
            const auto stats = spectrum_stats(f, need_res);
            const int nl = int(N)/2 - stats.peak/2;
            const int order = std::min(f.n-f.m, stats.order-1);
            const int threshold = int(N)/2 - (1 << (f.n/2));
            const bool bent = !(f.n & 1) && f.m <= f.n/2 && stats.peak == (1 << (f.n/2));
            const std::string detail = "统计全部 " + std::to_string(M-1) + " 个非零输出分量";
            add("nonlinearity","向量非线性度",std::to_string(nl),detail);
            add("resiliency","弹性阶",order<0?"不具备0阶弹性":std::to_string(order),detail);
            add("bent","多输出 Bent",bent?"满足":"不满足",detail);
            add("almost_optimal","几乎最优非线性度",nl >= threshold ? "满足" : "不满足","门槛 " + std::to_string(threshold));
        } else if (need_nl || need_res || need_linear) {
            int peak = 0, linear_peak = -1, first_nonzero_weight = f.n + 1;
            U peak_a = 0, peak_b = 0, linear_a = 1, linear_b = 1;
            for (U b = 1; b < M; ++b) {
                const auto& w = session.walsh(b);
                for (U a = 0; a < N; ++a) {
                    int absolute = std::abs(w[a]);
                    if (need_nl && absolute > peak) { peak = absolute; peak_a = a; peak_b = b; }
                    if (need_res && w[a] && std::popcount(a) < first_nonzero_weight) first_nonzero_weight = std::popcount(a);
                    if (need_linear && a && absolute > linear_peak) { linear_peak = absolute; linear_a = a; linear_b = b; }
                }
            }
            if (need_nl) {
                summary.nonlinearity = int(N)/2 - peak/2; summary.weak_a = peak_a; summary.weak_b = peak_b;
                add("nonlinearity", "向量非线性度", std::to_string(*summary.nonlinearity), "最弱分量 " + hex_fixed(peak_b,f.m) + "，输入掩码 " + hex_fixed(peak_a,f.n));
                if (wants(metrics,"bent")) { bool yes = f.n % 2 == 0 && f.m <= f.n/2 && peak == (1 << (f.n/2)); add("bent","多输出 Bent",yes?"满足":"不满足","全部非零分量需具有平坦 Walsh 谱"); }
                if (wants(metrics,"almost_optimal")) { int threshold = int(N)/2 - (f.n % 2 ? (1 << ((f.n-1)/2)) : (1 << (f.n/2))); add("almost_optimal","几乎最优非线性度",*summary.nonlinearity >= threshold ? "满足" : "不满足","门槛 " + std::to_string(threshold) + "；严格几乎最优需大于门槛"); }
            }
            if (need_res) { int order = first_nonzero_weight == 0 ? -1 : std::min(f.n-f.m, first_nonzero_weight-1); add("resiliency","弹性阶",order<0?"不具备0阶弹性":std::to_string(order),"检查全部非零输出分量的低重量 Walsh 系数"); }
            if (need_linear) {
                summary.linear_max = linear_peak; summary.linear_a = linear_a; summary.linear_b = linear_b;
                std::string witness = "输入掩码 " + hex_fixed(linear_a,f.n) + "，输出掩码 " + hex_fixed(linear_b,f.m) + "，带符号系数 " + std::to_string(session.walsh(linear_b)[linear_a]);
                add("linearity","最大线性相关幅度",std::to_string(linear_peak),witness);
                add("linear_bias","最大绝对线性偏差",decimal((long double)linear_peak/(2*N)),witness);
                add("linear_probability","最佳线性近似概率",decimal(0.5L+(long double)linear_peak/(2*N)),"等式或互补式的最大命中概率；"+witness);
            }
        }
        bool need_diff = wants(metrics,"diff_uniformity") || wants(metrics,"diff_probability") || wants(metrics,"diff_deviation") || wants(metrics,"diff_stddev") || wants(metrics,"pn") || wants(metrics,"apn") || wants(metrics,"ab");
        if (need_diff) {
            Count maximum = 0, deviation = 0, squared = 0; U max_a = 0, max_b = 0;
            bool need_max = wants(metrics,"diff_uniformity") || wants(metrics,"diff_probability") || wants(metrics,"pn") || wants(metrics,"apn") || wants(metrics,"ab");
            bool need_dev = wants(metrics,"diff_deviation"); bool need_std = wants(metrics,"diff_stddev");
            for (U a = 1; a < N; ++a) {
                auto row = ddt_row(f,a);
                for (U b = 0; b < M; ++b) {
                    Count value = row[b];
                    if (need_max && value > maximum) { maximum = value; max_a = a; max_b = b; }
                    if (need_dev || need_std) { Count diff = value > expected ? value-expected : expected-value; if (need_dev) deviation = std::max(deviation,diff); if (need_std) squared += diff*diff; }
                }
            }
            if (need_max) { summary.delta = maximum; summary.diff_a = max_a; summary.diff_b = max_b; }
            if (need_dev) summary.max_deviation = deviation;
            if (need_std) summary.stddev = std::sqrt((long double)squared/(M*(N-1)));
            std::string witness = "输入差分 " + hex_fixed(max_a,f.n) + "，输出差分 " + hex_fixed(max_b,f.m);
            add("diff_uniformity","差分均匀度",std::to_string(maximum),witness);
            add("diff_probability","最大差分概率",decimal((long double)maximum/N),witness);
            add("diff_deviation","差分最大偏差",std::to_string(deviation),"相对理想均值 " + std::to_string(expected));
            add("diff_stddev","差分标准差",decimal(summary.stddev.value_or(0)),"按所有非零输入差分与全部输出差分计算");
            add("pn","PN 判定",maximum == expected ? "满足" : "不满足","要求每个非零输入差分的输出分布均匀");
            add("apn","APN 判定",f.n == f.m && maximum == 2 ? "满足" : "不满足","要求 n=m 且差分均匀度为 2");
        }
        if (wants(metrics,"ab")) {
            bool yes = f.n == f.m && f.n >= 3 && (f.n & 1) && summary.delta == 2 && summary.nonlinearity == int(N)/2-(1<<((f.n-1)/2));
            add("ab","AB 判定",yes?"满足":"不满足","要求奇数维方阵、APN 且达到指定非线性度");
        }
        if (output.empty()) output = input.parent_path() / L"vbf_output";
        auto files = export_results(f,session,output,want_ddt,want_lat);
        std::string joined = "["; for (size_t i = 0; i < results.size(); ++i) { if (i) joined += ','; joined += result_json(results[i]); } joined += ']';
        std::cout << "{\"ok\":true,\"input\":{\"name\":" << json_string(utf8(input.filename().wstring())) << ",\"n\":" << f.n << ",\"m\":" << f.m << ",\"kind\":" << json_string(kind) << ",\"transposed\":" << (effective_transpose?"true":"false") << ",\"permutation\":" << (f.permutation()?"true":"false") << "},\"files\":" << paths_json(files) << ",\"results\":" << joined << "}\n";
        return 0;
    } catch (const std::exception& e) {
        std::cout << "{\"ok\":false,\"error\":" << json_string(e.what()) << "}\n";
        return 1;
    }
}
