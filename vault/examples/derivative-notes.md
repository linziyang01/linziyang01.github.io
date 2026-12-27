# 导数与常用公式笔记

这是一篇示例学习笔记，用来演示多级标题、目录、表格和 LaTeX 数学公式的混排效果。

## 一、基本求导公式

设 $u = u(x)$，$v = v(x)$ 均可导，则：

$$
(u \pm v)' = u' \pm v', \qquad (uv)' = u'v + uv'
$$

$$
\left(\frac{u}{v}\right)' = \frac{u'v - uv'}{v^2} \quad (v \neq 0)
$$

复合函数链式法则：若 $y = f(g(x))$，则

$$
\frac{dy}{dx} = \frac{dy}{du} \cdot \frac{du}{dx} = f'(u) \cdot g'(x)
$$

## 二、常见函数导数表

| 函数 $y$ | 导数 $y'$ | 备注 |
| :--- | :--- | :--- |
| $x^n$ | $n x^{n-1}$ | $n$ 为常数 |
| $e^x$ | $e^x$ | 自然指数函数 |
| $a^x$ | $a^x \ln a$ | $a > 0$ 且 $a \neq 1$ |
| $\ln x$ | $\dfrac{1}{x}$ | $x > 0$ |
| $\sin x$ | $\cos x$ | |
| $\cos x$ | $-\sin x$ | |
| $\tan x$ | $\sec^2 x$ | |

## 三、微积分基本定理

若 $f(x)$ 在 $[a, b]$ 上连续，$F(x)$ 是它的一个原函数，则牛顿—莱布尼茨公式为：

$$
\int_a^b f(x)\,dx = F(b) - F(a)
$$

二项式展开：

$$
(a+b)^n = \sum_{k=0}^{n} \binom{n}{k} a^{n-k} b^k
$$

## 四、极限

$$\lim_{x \to 0} \frac{\sin x}{x} = 1$$

$$\lim_{x \to \infty} \left(1 + \frac{1}{x}\right)^x = e$$

代码示例（代码块里的美元符号不会被当成公式）：

```python
# 数值近似求导：$x$ 不会被当成公式
def derivative(f, x, h=1e-6):
    return (f(x + h) - f(x - h)) / (2 * h)
```

> 回到上级目录或点击右上角「返回目录」即可浏览其他文件。
