"""Formal Taylor/dual algebra for exact Lie-rank certificates; no ODE integration."""
from fractions import Fraction
import math


class Modular:
    prime = 1000000007

    def __init__(self, value=0):
        if isinstance(value, Modular):
            self.v = value.v
        else:
            q = value if isinstance(value, Fraction) else Fraction(str(value))
            self.v = q.numerator * pow(q.denominator % self.prime, -1, self.prime) % self.prime

    def __add__(self, other):
        out = object.__new__(Modular); out.v = (self.v + Modular(other).v) % self.prime; return out
    __radd__ = __add__

    def __neg__(self):
        out = object.__new__(Modular); out.v = -self.v % self.prime; return out

    def __sub__(self, other): return self + -Modular(other)
    def __rsub__(self, other): return Modular(other) + -self

    def __mul__(self, other):
        out = object.__new__(Modular); out.v = self.v * Modular(other).v % self.prime; return out
    __rmul__ = __mul__

    def __truediv__(self, other):
        out = object.__new__(Modular); out.v = self.v * pow(Modular(other).v, -1, self.prime) % self.prime; return out
    def __rtruediv__(self, other): return Modular(other) / self

    def exp(self):
        assert self.v == 0, 'Generic exponential is centered at the exact reference point.'
        return Modular(1)

    def __repr__(self): return str(self.v)


class Dual:
    dimension = 6
    scalar = Modular

    def __init__(self, value=0, grad=None):
        if isinstance(value, Dual):
            self.value = value.value; self.grad = value.grad; return
        self.value = self.scalar(value)
        self.grad = [self.scalar(0) for _ in range(self.dimension)] if grad is None else grad

    def __add__(self, other):
        b = Dual(other); return Dual(self.value+b.value, [a+c for a,c in zip(self.grad,b.grad)])
    __radd__ = __add__
    def __neg__(self): return Dual(-self.value, [-a for a in self.grad])
    def __sub__(self, other): return self + -Dual(other)
    def __rsub__(self, other): return Dual(other) + -self

    def __mul__(self, other):
        b = Dual(other)
        return Dual(self.value*b.value, [a*b.value+self.value*c for a,c in zip(self.grad,b.grad)])
    __rmul__ = __mul__

    def inverse(self):
        v = self.scalar(1)/self.value
        return Dual(v, [-a*v*v for a in self.grad])
    def __truediv__(self, other): return self * Dual(other).inverse()
    def __rtruediv__(self, other): return Dual(other) * self.inverse()
    def exp(self):
        if isinstance(self.value, Modular): v=self.value.exp()
        else:
            import mpmath as mp
            v=mp.iv.exp(self.value)
        return Dual(v,[v*a for a in self.grad])


class Series:
    order = 0

    def __init__(self, value=0):
        self.c = ([Dual(v) for v in value] if isinstance(value,list) else [Dual(value)])
        self.c = (self.c+[Dual(0) for _ in range(self.order+1)])[:self.order+1]

    def __add__(self, other):
        b=Series(other) if not isinstance(other,Series) else other
        return Series([a+c for a,c in zip(self.c,b.c)])
    __radd__=__add__
    def __neg__(self):return Series([-a for a in self.c])
    def __sub__(self,other):return self + -(other if isinstance(other,Series) else Series(other))
    def __rsub__(self,other):return Series(other)+-self

    def __mul__(self,other):
        b=other if isinstance(other,Series) else Series(other)
        return Series([sum((self.c[j]*b.c[k-j] for j in range(k+1)),Dual(0)) for k in range(self.order+1)])
    __rmul__=__mul__

    def inverse(self):
        out=[self.c[0].inverse()]
        for k in range(1,self.order+1):
            out.append(-out[0]*sum((self.c[j]*out[k-j] for j in range(1,k+1)),Dual(0)))
        return Series(out)
    def __truediv__(self,other):return self*(other if isinstance(other,Series) else Series(other)).inverse()
    def __rtruediv__(self,other):return Series(other)*self.inverse()

    def __pow__(self,n):
        assert isinstance(n,int) and n>=0
        out=Series(1)
        for _ in range(n):out=out*self
        return out

    def exp(self):
        out=[self.c[0].exp()]
        for k in range(1,self.order+1):
            out.append(sum((j*self.c[j]*out[k-j] for j in range(1,k+1)),Dual(0))/k)
        return Series(out)


STATES=['X','N','G','F','E','Cd']


def vector_field(state,p,case):
    p={key:Series(value) for key,value in p.items()}
    x,n,g,f,e,cd=[state.get(s,Series(0)) for s in STATES]
    eps=p['eps'];total=g+f
    available_g='G' not in case.get('fixed',{})
    available_f='F' not in case.get('fixed',{})
    mu=p['mumax']*n/(n+p['KN']+eps) if available_g or available_f else Series(0)
    bg=p['bG']*g/(g+p['KG']+eps)*p['KIE']/(e+p['KIE'])
    bf=p['bF']*f/(f+p['KF']+eps)*p['KIG']/(g+p['KIG'])*p['KIE']/(e+p['KIE'])
    kd=p['dref']*(p['a_d']*(e-p['Eref'])).exp() if case.get('death',False) else Series(0)
    phi=p['phi'];growth=phi*mu
    m=p['m']*(total+eps)/(total+1+eps)
    dx=(growth-kd)*x;dn=-mu*x/p['YXN']
    dg=-(growth/p['YXG']+bg/p['YEG']+m*g/(total+eps))*x if available_g else Series(0)
    df=-(growth/p['YXF']+bf/p['YEF']+m*f/(total+eps))*x if available_f else Series(0)
    de=(bg+bf)*x
    stage=case['activation']
    if stage=='off':A=Series(0)
    elif stage=='full':A=Series(1)
    else:
        z=(p['S0']-total-5)/5;A=z*z*(3-2*z)
    q=A*(growth/p['YXC']+(bg+bf)/p['YEC'])*x
    cs=p['csref']*(p['cE']*(e-p['Eref'])+p['cS']*(total-p['Sref'])).exp()
    if case['gas']=='retention':dc=q;h=Series(0)
    else:dc=p['k']*(cs-cd);h=p['gain']*(q-dc)
    return dict(zip(STATES,[dx,dn,dg,df,de,dc])),h


def lie_jet(parameters,point,case,scalar,order=None):
    """Gradient of h,L_f h,... from formal coefficient recurrence, not time samples."""
    variables=[s for s in STATES if s not in case.get('fixed',{})]
    dimension=len(variables);order=dimension-1 if order is None else order
    Dual.dimension=dimension;Dual.scalar=staticmethod(scalar)
    coefficients={}
    for s in STATES:
        v=case.get('fixed',{}).get(s,point[s]);grad=[scalar(0) for _ in variables]
        if s in variables:grad[variables.index(s)]=scalar(1)
        coefficients[s]=[Dual(v,grad)]
    for degree in range(order):
        Series.order=degree
        y={s:Series(c) for s,c in coefficients.items()}
        rhs,_=vector_field(y,parameters,case)
        for s in STATES:
            coefficients[s].append(rhs[s].c[degree]/(degree+1))
    Series.order=order
    _,output=vector_field({s:Series(c) for s,c in coefficients.items()},parameters,case)
    matrix=[[a*math.factorial(i) for a in output.c[i].grad] for i in range(order+1)]
    return variables,matrix,output.c[0].value


def modular_rank(matrix):
    a=[[v.v for v in row] for row in matrix];p=Modular.prime;rank=0;pivots=[]
    for col in range(len(a[0])):
        pivot=next((i for i in range(rank,len(a)) if a[i][col]%p),None)
        if pivot is None:continue
        a[rank],a[pivot]=a[pivot],a[rank];inv=pow(a[rank][col],-1,p)
        a[rank]=[v*inv%p for v in a[rank]]
        for i in range(rank+1,len(a)):
            c=a[i][col];a[i]=[(v-c*w)%p for v,w in zip(a[i],a[rank])]
        pivots.append(col);rank+=1
        if rank==len(a):break
    return rank,pivots


def determinant_mod(matrix):
    a=[[v.v for v in row] for row in matrix];p=Modular.prime;det=1
    for col in range(len(a)):
        pivot=next((i for i in range(col,len(a)) if a[i][col]%p),None)
        if pivot is None:return 0
        if pivot!=col:a[col],a[pivot]=a[pivot],a[col];det=-det
        v=a[col][col];det=det*v%p;inv=pow(v,-1,p)
        for i in range(col+1,len(a)):
            c=a[i][col]*inv%p
            a[i]=[(x-c*y)%p for x,y in zip(a[i],a[col])]
    return det%p


def determinant_interval(matrix):
    import mpmath as mp
    a=[row[:] for row in matrix];det=mp.iv.mpf(1)
    excludes=lambda v: bool(v.a>0 or v.b<0)
    for col in range(len(a)):
        candidates=[i for i in range(col,len(a)) if excludes(a[i][col])]
        if not candidates:return None
        pivot=max(candidates,key=lambda i:abs(float(a[i][col].mid)))
        if pivot!=col:a[col],a[pivot]=a[pivot],a[col];det=-det
        v=a[col][col];det=det*v
        for i in range(col+1,len(a)):
            c=a[i][col]/v
            a[i]=[x-c*y for x,y in zip(a[i],a[col])]
    return det
