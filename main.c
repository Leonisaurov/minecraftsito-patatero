#include <stdio.h>

int main() {
    puts("Dame un numero: ");
    int n1;
    scanf("%d", &n1);
    puts("Dame otro numero: ");
    int n2;
    scanf("%d", &n2);
    puts("Que quieres hacer?");
    char oper;
    scanf("%c", &oper);
    switch (oper) {
        case '+':
            printf("El resultado es: %d\n", n1 + n2);
    }

    return 0;
}
